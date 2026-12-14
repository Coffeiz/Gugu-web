import io
import json
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.models import ChatAttachment, ConversationMessage, ConversationPendingQueue, ConversationSession, File, MindNode, Project
from app.services.data_portability.projection import (
    RECORD_SPECS, ensure_origin, ensure_portable_identities, project_record,
    write_record_stream,
)
from app.models import UserPreferences
from app.services import personality_preferences
from app.services.data_portability import api_jobs, import_apply
from app.services.data_portability.producers import build_record_producers
from app.services.data_portability.identity_map import SQLitePortableIdentityMap


@pytest.mark.asyncio
async def test_preferences_export_reads_reply_style_from_user_prompt_file(db, user_a, tmp_path, monkeypatch):
    monkeypatch.setattr(
        personality_preferences,
        "get_settings",
        lambda: SimpleNamespace(storage=SimpleNamespace(local_path=str(tmp_path))),
    )
    assert personality_preferences.write_reply_style_file(user_a.id, "先给结论")
    preferences = UserPreferences(user_id=user_a.id, data_json='{"custom_reply_style_enabled":true,"theme":"dark"}')
    db.add(preferences)
    await db.flush()

    record = await project_record(
        db,
        user_id=user_a.id,
        origin_id=uuid4(),
        spec=next(spec for spec in RECORD_SPECS if spec.record_type == "preferences"),
        row=preferences,
        identities={("preferences", str(preferences.id)): "portable-preferences"},
    )

    assert record.fields["data"] == {
        "custom_reply_style_enabled": True,
        "theme": "dark",
        "custom_reply_style": "先给结论",
    }


@pytest.mark.asyncio
async def test_projection_uses_stable_random_identity_and_explicit_project_allowlist(db, user_a):
    project = Project(user_id=user_a.id, name="迁移样例", status="active")
    db.add(project)
    await db.flush()

    origin_id = await ensure_origin(db, user_a.id)
    first = await ensure_portable_identities(db, user_id=user_a.id, origin_id=origin_id)
    portable_id = first[("project", str(project.id))]
    record = await project_record(
        db,
        user_id=user_a.id,
        origin_id=origin_id,
        spec=next(spec for spec in RECORD_SPECS if spec.record_type == "project"),
        row=project,
        identities=first,
    )
    await db.commit()

    second = await ensure_portable_identities(db, user_id=user_a.id, origin_id=origin_id)
    assert second[("project", str(project.id))] == portable_id
    assert record.portable_id == portable_id
    assert record.fields["name"] == "迁移样例"
    assert "id" not in record.fields and "user_id" not in record.fields
    assert "storage_key" not in record.fields and "api_key" not in record.fields


@pytest.mark.asyncio
async def test_projection_downgrades_reference_when_target_category_is_not_exported(db, user_a):
    target = File(
        user_id=user_a.id, display_name="说明文档", ext="md", storage_key="private/object",
    )
    db.add(target)
    await db.flush()
    node = MindNode(
        user_id=user_a.id, kind="ref", title="说明文档", content_md="引用快照",
        content_plain="引用快照", ref_type="file", ref_id=target.id,
        ref_snapshot={"summary": "引用快照"},
    )
    db.add(node)
    await db.flush()

    record = await project_record(
        db, user_id=user_a.id, origin_id=uuid4(),
        spec=next(spec for spec in RECORD_SPECS if spec.record_type == "mind_node"),
        row=node,
        identities={("mind_node", str(node.id)): "portable-node", ("file", str(target.id)): "portable-file"},
        selected_categories={"mind"},
    )

    assert record.fields["kind"] == "note"
    assert record.fields["reference_snapshot"] == {"summary": "引用快照"}
    assert record.relations == []
    assert "ref_id" not in record.fields and "storage_key" not in record.fields


@pytest.mark.asyncio
async def test_soft_deleted_note_export_keeps_tombstone_but_excludes_user_content(db, user_a):
    secret_title = "已删除标题-不得进入归档"
    secret_body = "已删除正文-不得进入归档"
    deleted_at = datetime(2026, 10, 1, tzinfo=timezone.utc)
    node = MindNode(
        user_id=user_a.id, kind="note", title=secret_title,
        content_md=secret_body, content_plain=secret_body, deleted_at=deleted_at,
    )
    db.add(node)
    await db.flush()

    spec = next(item for item in RECORD_SPECS if item.record_type == "mind_node")
    record = await project_record(
        db, user_id=user_a.id, origin_id=uuid4(), spec=spec, row=node,
        identities={("mind_node", str(node.id)): "portable-deleted-note"},
    )

    assert record.deleted_at == deleted_at.isoformat()
    assert record.fields["title"] is None
    assert record.fields["content_md"] == ""
    assert record.fields["content_plain"] == ""
    assert secret_title not in record.model_dump_json()
    assert secret_body not in record.model_dump_json()


@pytest.mark.asyncio
async def test_portable_identity_creation_is_scoped_to_authenticated_owner(db, user_a, user_b):
    own = Project(user_id=user_a.id, name="我的项目")
    other = Project(user_id=user_b.id, name="其他账号项目")
    db.add_all([own, other])
    await db.flush()

    origin_id = await ensure_origin(db, user_a.id)
    identities = await ensure_portable_identities(db, user_id=user_a.id, origin_id=origin_id)

    assert ("project", str(own.id)) in identities
    assert ("project", str(other.id)) not in identities

    stream = io.BytesIO()
    count = await write_record_stream(
        stream,
        db,
        user_id=user_a.id,
        origin_id=origin_id,
        identities=identities,
        spec=next(spec for spec in RECORD_SPECS if spec.record_type == "project"),
        batch_size=1,
    )
    lines = [json.loads(line) for line in stream.getvalue().splitlines()]
    assert count == 1
    assert [line["fields"]["name"] for line in lines] == ["我的项目"]


@pytest.mark.asyncio
async def test_conversation_messages_are_owner_scoped_through_parent_session(db, user_a, user_b):
    own_session = ConversationSession(user_id=user_a.id, title="我的会话", source="web")
    foreign_session = ConversationSession(user_id=user_b.id, title="其他账号", source="web")
    db.add_all([own_session, foreign_session])
    await db.flush()
    own_message = ConversationMessage(session_id=own_session.id, role="user", content="可导出正文")
    foreign_message = ConversationMessage(session_id=foreign_session.id, role="user", content="不可导出正文")
    db.add_all([own_message, foreign_message])
    await db.flush()

    origin_id = await ensure_origin(db, user_a.id)
    identities = await ensure_portable_identities(db, user_id=user_a.id, origin_id=origin_id)
    stream = io.BytesIO()
    message_spec = next(spec for spec in RECORD_SPECS if spec.record_type == "message")
    count = await write_record_stream(
        stream, db, user_id=user_a.id, origin_id=origin_id,
        identities=identities, spec=message_spec,
    )
    lines = [json.loads(line) for line in stream.getvalue().splitlines()]

    assert count == 1
    assert lines[0]["fields"]["content"] == "可导出正文"
    assert "不可导出正文" not in stream.getvalue().decode()
    assert "session_id" not in lines[0]["fields"]
    assert lines[0]["relations"][0]["target_portable_id"] == identities[("conversation", str(own_session.id))]


@pytest.mark.asyncio
async def test_chat_attachments_are_scoped_by_owned_parent_and_referenced_drafts(db, user_a, user_b):
    own_session = ConversationSession(user_id=user_a.id, title="自己的会话", source="web")
    foreign_session = ConversationSession(user_id=user_b.id, title="其他会话", source="web")
    db.add_all([own_session, foreign_session])
    await db.flush()
    own_message = ConversationMessage(session_id=own_session.id, role="user", content="附件")
    foreign_message = ConversationMessage(session_id=foreign_session.id, role="user", content="他人附件")
    db.add_all([own_message, foreign_message])
    await db.flush()
    own = ChatAttachment(
        attach_id="own-attached", user_id=user_a.id, message_id=own_message.id,
        storage_key=f"{user_a.id}/.chat/own", state="attached", size=3,
    )
    foreign = ChatAttachment(
        attach_id="foreign-attached", user_id=user_b.id, message_id=foreign_message.id,
        storage_key=f"{user_b.id}/.chat/foreign", state="attached", size=7,
    )
    referenced_draft = ChatAttachment(
        attach_id="own-draft", user_id=user_a.id, storage_key=f"{user_a.id}/.chat/draft",
        state="draft", size=5,
    )
    orphan_draft = ChatAttachment(
        attach_id="orphan-draft", user_id=user_a.id, storage_key=f"{user_a.id}/.chat/orphan",
        state="draft", size=6,
    )
    db.add_all([own, foreign, referenced_draft, orphan_draft])
    db.add(ConversationPendingQueue(
        user_id=user_a.id, queue_id="pending-1", session_id=own_session.id,
        items=[{"key": "draft-1", "text": "尚未发送", "attachments": [{"attach_id": "own-draft"}]}],
    ))
    await db.flush()

    origin_id = await ensure_origin(db, user_a.id)
    identities = await ensure_portable_identities(db, user_id=user_a.id, origin_id=origin_id)
    attachment_spec = next(spec for spec in RECORD_SPECS if spec.record_type == "chat_attachment")
    stream = io.BytesIO()
    count = await write_record_stream(
        stream, db, user_id=user_a.id, origin_id=origin_id,
        identities=identities, spec=attachment_spec,
        selected_categories={"conversations", "drafts", "files"},
    )
    lines = [json.loads(line) for line in stream.getvalue().splitlines()]
    exported_ids = {item["portable_id"] for item in lines}

    assert count == 2
    assert identities.get(("chat_attachment", own.attach_id)) in exported_ids
    assert identities.get(("chat_attachment", referenced_draft.attach_id)) in exported_ids
    assert identities.get(("chat_attachment", foreign.attach_id)) not in exported_ids
    assert identities.get(("chat_attachment", orphan_draft.attach_id)) not in identities
    assert "storage_key" not in stream.getvalue().decode()
    categories = (await api_jobs.export_preview(db, user_a.id))["categories"]
    assert categories["conversations"]["bytes"] == 3
    assert categories["drafts"]["bytes"] == 5


@pytest.mark.asyncio
async def test_export_producers_filter_preferences_and_account_security_fields(db, user_a):
    db.add(Project(user_id=user_a.id, name="用户项目"))
    db.add(UserPreferences(user_id=user_a.id, data_json=(
        '{"locale":"zh-CN","theme":"dark","shell_dangerous_enabled":true,'
        '"smtp_password":"never-export"}'
    )))
    await db.flush()

    origin_id, _identities, producers = await build_record_producers(
        db,
        user_id=user_a.id,
        selected_categories={"account", "preferences", "projects"},
    )
    outputs = {}
    for producer in producers:
        output = io.BytesIO()
        record_count = await producer.write(output)
        outputs[producer.path] = (record_count, output.getvalue())

    account = json.loads(outputs["records/account.json"][1])
    preferences = json.loads(outputs["records/preferences.json"][1])
    projects = [json.loads(line) for line in outputs["records/projects.jsonl"][1].splitlines()]
    assert origin_id
    assert account["fields"]["username"] == user_a.username
    assert "id" not in account["fields"] and "user_id" not in account["fields"]
    assert preferences["fields"]["data"] == {"locale": "zh-CN", "theme": "dark"}
    assert len(projects) == 1 and projects[0]["fields"]["name"] == "用户项目"


@pytest.mark.asyncio
async def test_large_export_identity_lookup_uses_private_spill_map(db, user_a):
    project = Project(user_id=user_a.id, name="spill map")
    db.add(project)
    await db.flush()

    identity_map = SQLitePortableIdentityMap()
    path = identity_map.path
    origin_id, identities, producers = await build_record_producers(
        db,
        user_id=user_a.id,
        selected_categories={"projects"},
        identity_map=identity_map,
    )
    project_producer = next(item for item in producers if item.category == "projects")
    output = io.BytesIO()
    assert await project_producer.write(output) == 1
    payload = json.loads(output.getvalue().splitlines()[0])
    assert identities.get(("project", str(project.id))) == payload["portable_id"]
    assert Path(path).stat().st_mode & 0o777 == 0o600
    identity_map.close()
    assert not Path(path).exists()


@pytest.mark.asyncio
@pytest.mark.parametrize("on_disk", [False, True])
async def test_export_shared_content_keeps_each_attachment_readable(
    db, user_a, monkeypatch, tmp_path, request, on_disk,
):
    import zipfile

    session = ConversationSession(user_id=user_a.id, title="测试", source="web")
    db.add(session)
    await db.flush()
    project = Project(user_id=user_a.id, name="项目")
    db.add(project)
    await db.flush()
    db.add_all([
        File(user_id=user_a.id, project_id=project.id, display_name="项目文件", ext="md",
             storage_key="project/a", size_bytes=3),
        File(user_id=user_a.id, display_name="个人文件", ext="md", storage_key="personal/a", size_bytes=3),
    ])
    payloads = {"a": b"abc", "b": b"abc", "c": b"xyz", "project/a": b"prj", "personal/a": b"lib"}
    for index, key in enumerate(("a", "a", "b", "c")):
        message = ConversationMessage(session_id=session.id, role="user", content="附件")
        db.add(message)
        await db.flush()
        db.add(ChatAttachment(
            attach_id=f"attachment-{index}", user_id=user_a.id, message_id=message.id,
            storage_key=key, state="attached", size=3,
        ))
    await db.flush()
    restored = []

    async def stat(key):
        return SimpleNamespace(size=3, mtime=None, checksum=None)

    async def chunks(key):
        yield payloads[key]

    async def put(key, stream, size, mime):
        restored.append(stream.read())

    storage = SimpleNamespace(stat=stat, iter_chunks=chunks, put_stream=put)
    monkeypatch.setattr("app.services.storage.get_storage", lambda: storage)
    monkeypatch.setattr(import_apply, "get_storage", lambda: storage)
    preview = await api_jobs.export_preview(db, user_a.id)
    # 预览只查数据库，三个不同存储键共 9 字节，归档按内容进一步减少到 6 字节。
    assert preview["categories"]["conversations"]["bytes"] == 9
    identity_map = SQLitePortableIdentityMap(tmp_path) if on_disk else None
    if identity_map is not None:
        request.addfinalizer(identity_map.close)
    _, _, producers = await build_record_producers(
        db, user_id=user_a.id, selected_categories={"projects", "conversations", "files"}, identity_map=identity_map,
    )
    outputs = {}
    for producer in producers:
        stream = io.BytesIO()
        await producer.write(stream)
        outputs[producer.path] = stream.getvalue()
    path = "assets/chat/chat_attachment.bin"
    assert preview["categories"]["files"]["bytes"] == 6
    assert outputs["assets/files/file.bin"] in (b"prjlib", b"libprj")
    assert outputs[path] == b"abcxyz"
    records = outputs["records/conversations/attachments.jsonl"].splitlines()
    with zipfile.ZipFile(io.BytesIO(), "w") as archive:
        archive.writestr(path, outputs[path])
        for line in records:
            await import_apply._store_asset(
                archive, json.loads(line)["fields"]["asset"], user_id=user_a.id,
                job_id=uuid4(), written_storage_keys=[],
            )
    assert restored == [b"abc", b"abc", b"abc", b"xyz"]
    payloads["b"] = b"bad"
    with pytest.raises(ValueError, match="发生变化"):
        await next(p for p in producers if p.path == path).write(io.BytesIO())


@pytest.mark.asyncio
async def test_without_files_preserves_project_message_and_draft_text(db, user_a, monkeypatch):
    session = ConversationSession(user_id=user_a.id, title="会话", source="web")
    project = Project(user_id=user_a.id, name="项目")
    db.add_all([session, project])
    await db.flush()
    message = ConversationMessage(
        session_id=session.id, role="user", content="正文", files=[{"attach_id": "attached-a"}],
        references_json=[{"type": "file", "id": 1}],
    )
    db.add(message)
    await db.flush()
    db.add_all([
        File(user_id=user_a.id, project_id=project.id, display_name="项目文件", ext="md", storage_key="project/a"),
        File(user_id=user_a.id, display_name="个人文件", ext="md", storage_key="personal/a"),
        ChatAttachment(attach_id="attached-a", user_id=user_a.id, message_id=message.id,
                       storage_key="chat/a", state="attached", size=3),
        ChatAttachment(attach_id="draft-a", user_id=user_a.id, storage_key="chat/b", state="draft", size=3),
        ConversationPendingQueue(user_id=user_a.id, queue_id="queue", session_id=session.id,
            items=[{"key": "draft", "text": "草稿", "attachments": [{"attach_id": "draft-a"}]}]),
    ])
    await db.flush()
    monkeypatch.setattr("app.services.storage.get_storage", lambda: pytest.fail("关闭文件后不应读取存储"))
    _, _, producers = await build_record_producers(
        db, user_id=user_a.id, selected_categories={"projects", "conversations", "drafts"},
    )
    records = {}
    for producer in producers:
        assert not producer.path.startswith(("assets/", "records/files/"))
        assert not producer.path.endswith("attachments.jsonl")
        stream = io.BytesIO()
        await producer.write(stream)
        records[producer.path] = [json.loads(line)["fields"] for line in stream.getvalue().splitlines()]
    assert records["records/projects.jsonl"][0]["name"] == "项目"
    fields = records["records/conversations/messages.jsonl"][0]
    assert fields["content"] == "正文"
    assert not fields.get("files") and not fields.get("references")
    draft = records["records/conversations/drafts.jsonl"][0]["items"][0]
    assert draft["text"] == "草稿" and not draft["attachments"]
