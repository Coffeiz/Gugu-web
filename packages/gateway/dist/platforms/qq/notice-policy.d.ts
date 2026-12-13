export type QqNoticeKind = 'reply' | 'intermediate' | 'tool' | 'compaction';
/** 原始消息 ID 由宿主按会话范围读取，工具回执必须走被动回复。 */
export declare function resolveQqNoticeTarget(kind: QqNoticeKind, originalMessageId?: string, receivedAtMs?: number): {
    mode: "active";
} | {
    mode: "rejected";
} | {
    processNotice?: {
        receivedAtMs: number | undefined;
    } | undefined;
    mode: "passive";
    messageId: string;
};
