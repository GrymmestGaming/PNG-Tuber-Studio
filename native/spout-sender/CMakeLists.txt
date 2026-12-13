cmake_minimum_required(VERSION 3.15)
project(spout_sender)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(SPOUT_SDK "${CMAKE_CURRENT_SOURCE_DIR}/../../vendor/Spout2/SPOUTSDK")
set(SPOUT_GL "${SPOUT_SDK}/SpoutGL")
set(SPOUT_DX "${SPOUT_SDK}/SpoutDirectX/SpoutDX")

include_directories(
  ${CMAKE_JS_INC}
  ${SPOUT_DX}
  ${SPOUT_GL}
)

set(SOURCES
  addon.cpp
  ${SPOUT_DX}/SpoutDX.cpp
  ${SPOUT_GL}/SpoutCopy.cpp
  ${SPOUT_GL}/SpoutDirectX.cpp
  ${SPOUT_GL}/SpoutFrameCount.cpp
  ${SPOUT_GL}/SpoutSenderNames.cpp
  ${SPOUT_GL}/SpoutSharedMemory.cpp
  ${SPOUT_GL}/SpoutUtils.cpp
  ${CMAKE_JS_SRC}
)

# The addon carries its own C++ runtime, so it loads on a PC without the
# Visual Studio redistributable.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

add_library(${PROJECT_NAME} SHARED ${SOURCES})
set_target_properties(${PROJECT_NAME} PROPERTIES PREFIX "" SUFFIX ".node")
target_compile_definitions(${PROJECT_NAME} PRIVATE SPOUT_BUILD_STATIC NOMINMAX)
target_link_libraries(${PROJECT_NAME} ${CMAKE_JS_LIB} d3d11.lib dxgi.lib opengl32.lib)
