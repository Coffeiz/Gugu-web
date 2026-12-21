#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#import <dispatch/dispatch.h>
#include <node_api.h>

struct NotificationWork {
  napi_async_work work = nullptr;
  napi_deferred deferred = nullptr;
  napi_env env = nullptr;
  bool request = false;
  const char *status = "unsupported";
};

static const char *NormalizeStatus(UNAuthorizationStatus status) {
  switch (status) {
    case UNAuthorizationStatusAuthorized:
    case UNAuthorizationStatusProvisional:
      return "granted";
    case UNAuthorizationStatusDenied:
      return "denied";
    case UNAuthorizationStatusNotDetermined:
      return "default";
    default:
      return "unsupported";
  }
}

static void ExecuteNotificationWork(napi_env env, void *data) {
  NotificationWork *work = static_cast<NotificationWork *>(data);
  // 没有应用包标识时（例如直接用 node 加载）调用 UNUserNotificationCenter 会抛异常。
  if ([NSBundle mainBundle].bundleIdentifier == nil) {
    work->status = "unsupported";
    return;
  }
  dispatch_semaphore_t semaphore = dispatch_semaphore_create(0);
  __block const char *result = "unsupported";
  UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
  if (work->request) {
    [center requestAuthorizationWithOptions:(UNAuthorizationOptionAlert | UNAuthorizationOptionSound)
                          completionHandler:^(BOOL granted, NSError *error) {
      // 请求失败不代表用户拒绝，保留重新请求的入口。
      result = error ? "default" : (granted ? "granted" : "denied");
      dispatch_semaphore_signal(semaphore);
    }];
  } else {
    [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
      result = NormalizeStatus(settings.authorizationStatus);
      dispatch_semaphore_signal(semaphore);
    }];
  }
  dispatch_semaphore_wait(semaphore, DISPATCH_TIME_FOREVER);
  work->status = result;
}

static void CompleteNotificationWork(napi_env env, napi_status status, void *data) {
  NotificationWork *work = static_cast<NotificationWork *>(data);
  napi_value result;
  if (status == napi_ok) {
    napi_create_string_utf8(env, work->status, NAPI_AUTO_LENGTH, &result);
    napi_resolve_deferred(env, work->deferred, result);
  } else {
    napi_create_string_utf8(env, "unsupported", NAPI_AUTO_LENGTH, &result);
    napi_resolve_deferred(env, work->deferred, result);
  }
  napi_delete_async_work(env, work->work);
  delete work;
}

static napi_value CreateWork(napi_env env, napi_callback_info info, bool request) {
  napi_value promise;
  napi_deferred deferred;
  napi_create_promise(env, &deferred, &promise);
  NotificationWork *work = new NotificationWork();
  work->env = env;
  work->deferred = deferred;
  work->request = request;
  napi_value resourceName;
  napi_create_string_utf8(env, request ? "requestNotificationAuthorization" : "getNotificationAuthorizationStatus", NAPI_AUTO_LENGTH, &resourceName);
  napi_create_async_work(env, nullptr, resourceName, ExecuteNotificationWork, CompleteNotificationWork, work, &work->work);
  napi_queue_async_work(env, work->work);
  return promise;
}

static napi_value GetNotificationAuthorizationStatus(napi_env env, napi_callback_info info) {
  return CreateWork(env, info, false);
}

static napi_value RequestNotificationAuthorization(napi_env env, napi_callback_info info) {
  return CreateWork(env, info, true);
}

NAPI_MODULE_INIT() {
  napi_value statusFn, requestFn;
  napi_create_function(env, "getNotificationAuthorizationStatus", NAPI_AUTO_LENGTH, GetNotificationAuthorizationStatus, nullptr, &statusFn);
  napi_create_function(env, "requestNotificationAuthorization", NAPI_AUTO_LENGTH, RequestNotificationAuthorization, nullptr, &requestFn);
  napi_set_named_property(env, exports, "getNotificationAuthorizationStatus", statusFn);
  napi_set_named_property(env, exports, "requestNotificationAuthorization", requestFn);
  return exports;
}
