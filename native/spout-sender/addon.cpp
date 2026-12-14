// Spout2 senders for PNG Tuber Animator. Electron hands over a picture as BGRA
// pixels and the Spout SDK puts it on the graphics card. OBS picks it up with a
// Spout2 source, so the picture keeps its clear background and no window is
// captured.
//
// Four senders, one for each avatar window. Each one keeps its own DirectX 11
// device, so stopping one cannot break another.
#include <node_api.h>
#include <string>
#include "SpoutDX.h"
#include "SpoutSenderNames.h"

static const int MAX_SENDERS = 4;

struct SenderSlot {
  spoutDX dx;
  bool open;
  std::string name;
  unsigned int width;
  unsigned int height;
};

static SenderSlot gSlots[MAX_SENDERS];

static napi_value MakeBool(napi_env env, bool value) {
  napi_value out = nullptr;
  napi_get_boolean(env, value, &out);
  return out;
}

static bool ReadName(napi_env env, napi_value value, std::string& out) {
  char buffer[256] = {0};
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, buffer, sizeof(buffer) - 1, &length) != napi_ok) {
    return false;
  }
  out.assign(buffer, length);
  return !out.empty();
}

static SenderSlot* FindOpen(const std::string& name) {
  for (int i = 0; i < MAX_SENDERS; i++) {
    if (gSlots[i].open && gSlots[i].name == name) return &gSlots[i];
  }
  return nullptr;
}

static SenderSlot* FindFree() {
  for (int i = 0; i < MAX_SENDERS; i++) {
    if (!gSlots[i].open) return &gSlots[i];
  }
  return nullptr;
}

static void CloseSlot(SenderSlot* slot) {
  if (!slot) return;
  slot->dx.ReleaseSender();
  slot->dx.CloseDirectX11();
  slot->open = false;
  slot->name.clear();
  slot->width = 0;
  slot->height = 0;
}

// start(name, width, height) -> true when the graphics card said yes.
static napi_value Start(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value argv[3] = {nullptr, nullptr, nullptr};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);

  std::string name;
  uint32_t width = 0;
  uint32_t height = 0;
  if (argc < 3 || !ReadName(env, argv[0], name)) return MakeBool(env, false);
  napi_get_value_uint32(env, argv[1], &width);
  napi_get_value_uint32(env, argv[2], &height);
  if (width == 0 || height == 0) return MakeBool(env, false);

  SenderSlot* slot = FindOpen(name);
  if (!slot) {
    slot = FindFree();
    if (!slot) return MakeBool(env, false);
    if (!slot->dx.OpenDirectX11()) return MakeBool(env, false);
    slot->open = true;
    slot->name = name;
  }
  slot->dx.SetSenderName(slot->name.c_str());
  // Electron gives BGRA pixels, and that is a format Spout already shares.
  slot->dx.SetSenderFormat(DXGI_FORMAT_B8G8R8A8_UNORM);
  slot->width = width;
  slot->height = height;
  return MakeBool(env, true);
}

// send(name, pixels, width, height) -> true when the frame went out.
static napi_value Send(napi_env env, napi_callback_info info) {
  size_t argc = 4;
  napi_value argv[4] = {nullptr, nullptr, nullptr, nullptr};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);

  std::string name;
  if (argc < 4 || !ReadName(env, argv[0], name)) return MakeBool(env, false);
  SenderSlot* slot = FindOpen(name);
  if (!slot) return MakeBool(env, false);

  void* data = nullptr;
  size_t length = 0;
  if (napi_get_buffer_info(env, argv[1], &data, &length) != napi_ok || data == nullptr) {
    return MakeBool(env, false);
  }
  uint32_t width = 0;
  uint32_t height = 0;
  napi_get_value_uint32(env, argv[2], &width);
  napi_get_value_uint32(env, argv[3], &height);
  if (width == 0 || height == 0) return MakeBool(env, false);
  if (length < static_cast<size_t>(width) * height * 4) return MakeBool(env, false);

  slot->width = width;
  slot->height = height;
  return MakeBool(env, slot->dx.SendImage(static_cast<const unsigned char*>(data), width, height));
}

// stop(name) stops one sender. stop() stops every sender.
static napi_value Stop(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1] = {nullptr};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);

  std::string name;
  if (argc > 0 && ReadName(env, argv[0], name)) {
    CloseSlot(FindOpen(name));
    return MakeBool(env, true);
  }
  for (int i = 0; i < MAX_SENDERS; i++) {
    if (gSlots[i].open) CloseSlot(&gSlots[i]);
  }
  return MakeBool(env, true);
}

// size(name) -> the size of that sender, or of the first open one.
static napi_value Size(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1] = {nullptr};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);

  SenderSlot* slot = nullptr;
  std::string name;
  if (argc > 0 && ReadName(env, argv[0], name)) slot = FindOpen(name);
  if (!slot) {
    for (int i = 0; i < MAX_SENDERS && !slot; i++) {
      if (gSlots[i].open) slot = &gSlots[i];
    }
  }
  napi_value out = nullptr;
  napi_create_object(env, &out);
  napi_value w = nullptr;
  napi_value h = nullptr;
  napi_create_uint32(env, slot ? slot->width : 0, &w);
  napi_create_uint32(env, slot ? slot->height : 0, &h);
  napi_set_named_property(env, out, "width", w);
  napi_set_named_property(env, out, "height", h);
  napi_set_named_property(env, out, "open", MakeBool(env, slot != nullptr));
  return out;
}

// senders() -> the names Spout shows right now. The app uses this to check that
// its own senders are there, without OBS.
static napi_value Senders(napi_env env, napi_callback_info) {
  spoutSenderNames names;
  const int count = names.GetSenderCount();
  napi_value list = nullptr;
  napi_create_array_with_length(env, count > 0 ? count : 0, &list);
  unsigned int added = 0;
  for (int i = 0; i < count; i++) {
    char name[256] = {0};
    if (names.GetSender(i, name, sizeof(name)) && name[0] != 0) {
      napi_value item = nullptr;
      napi_create_string_utf8(env, name, NAPI_AUTO_LENGTH, &item);
      napi_set_element(env, list, added, item);
      added += 1;
    }
  }
  return list;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    {"start", nullptr, Start, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"send", nullptr, Send, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stop", nullptr, Stop, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"size", nullptr, Size, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"senders", nullptr, Senders, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
