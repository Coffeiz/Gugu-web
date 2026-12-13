/** 项目操作通过注入的宿主客户端执行，身份与权限由宿主校验。 */
export function createProjectCommands(client) {
    return {
        list: (options = {}, signal) => client.invoke('project', 'list', options, signal),
        get: (id, signal) => client.invoke('project', 'get', { id }, signal),
        create: (fields, signal) => client.invoke('project', 'create', { fields }, signal),
        update: (id, fields, signal) => client.invoke('project', 'update', { id, fields }, signal),
        delete: (id, signal) => client.invoke('project', 'delete', { id }, signal),
        restore: (id, signal) => client.invoke('project', 'restore', { id }, signal),
    };
}
