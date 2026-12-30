/* The few Node-API calls Mac.swift makes. The interface is stable across Node and Electron versions, so the add-on needs no rebuild for either. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct napi_env__ *napi_env;
typedef struct napi_value__ *napi_value;
typedef struct napi_callback_info__ *napi_callback_info;
typedef struct napi_threadsafe_function__ *napi_threadsafe_function;
typedef napi_value (*napi_callback)(napi_env, napi_callback_info);
typedef void (*napi_finalize)(napi_env, void *data, void *hint);
typedef void (*napi_threadsafe_function_call_js)(napi_env, napi_value callback, void *context, void *data);

int napi_create_function(napi_env, const char *name, size_t length, napi_callback, void *data, napi_value *result);
int napi_set_named_property(napi_env, napi_value object, const char *name, napi_value value);
int napi_get_cb_info(napi_env, napi_callback_info, size_t *count, napi_value *values, napi_value *receiver, void **data);
int napi_create_string_utf8(napi_env, const char *text, size_t length, napi_value *result);
int napi_get_value_string_utf8(napi_env, napi_value, char *text, size_t size, size_t *length);
int napi_get_value_int32(napi_env, napi_value, int32_t *result);
int napi_get_undefined(napi_env, napi_value *result);
int napi_call_function(napi_env, napi_value receiver, napi_value function, size_t count, const napi_value *values, napi_value *result);
int napi_create_threadsafe_function(napi_env, napi_value function, napi_value resource, napi_value name, size_t max_queue, size_t threads,
                                    void *finalize_data, napi_finalize, void *context, napi_threadsafe_function_call_js, napi_threadsafe_function *result);
int napi_call_threadsafe_function(napi_threadsafe_function, void *data, int blocking);
int napi_unref_threadsafe_function(napi_env, napi_threadsafe_function);
