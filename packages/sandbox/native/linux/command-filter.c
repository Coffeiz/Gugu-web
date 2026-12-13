// 在目标镜像构建时生成，由 bwrap 在完成挂载后、执行用户命令前安装。
// 容器内 /proc/sys 只读，不能通过写入 max_user_namespaces 阻止嵌套命名空间。
#define _GNU_SOURCE
#include <errno.h>
#include <sched.h>
#include <seccomp.h>
#include <unistd.h>

int main(void) {
    scmp_filter_ctx filter = seccomp_init(SCMP_ACT_ALLOW);
    if (!filter) return 1;
    const int blocked[] = {
        SCMP_SYS(unshare), SCMP_SYS(setns), SCMP_SYS(mount), SCMP_SYS(umount2),
        SCMP_SYS(pivot_root), SCMP_SYS(sethostname), SCMP_SYS(ptrace)
    };
    for (unsigned i = 0; i < sizeof(blocked) / sizeof(blocked[0]); ++i) {
        if (seccomp_rule_add(filter, SCMP_ACT_ERRNO(EPERM), blocked[i], 0)) return 1;
    }
    // 普通 fork 和线程仍可用。让 libc 回到可过滤标志位的 clone 接口。
    if (seccomp_rule_add(filter, SCMP_ACT_ERRNO(ENOSYS), SCMP_SYS(clone3), 0)) return 1;
    const unsigned namespaces[] = { CLONE_NEWUSER, CLONE_NEWNS, CLONE_NEWNET,
        CLONE_NEWPID, CLONE_NEWIPC, CLONE_NEWUTS, CLONE_NEWCGROUP };
    for (unsigned i = 0; i < sizeof(namespaces) / sizeof(namespaces[0]); ++i) {
        unsigned flag = namespaces[i];
        if (seccomp_rule_add(filter, SCMP_ACT_ERRNO(EPERM), SCMP_SYS(clone), 1,
                             SCMP_A0(SCMP_CMP_MASKED_EQ, flag, flag))) return 1;
    }
    int result = seccomp_export_bpf(filter, STDOUT_FILENO);
    seccomp_release(filter);
    return result != 0;
}
