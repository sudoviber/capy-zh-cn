// 用法：spawn <程序> [参数…]
// 把自己替换成目标程序，并声明由它自己承担系统权限（与 Chromium、LLDB 的做法相同）。
#include <dlfcn.h>
#include <spawn.h>
#include <stdio.h>
#include <string.h>

extern char **environ;

int main(int argc, char **argv) {
  if (argc < 2) return 64;
  posix_spawnattr_t attr;
  posix_spawnattr_init(&attr);
  posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETEXEC);
  int (*disclaim)(posix_spawnattr_t *, int) = dlsym(RTLD_DEFAULT, "responsibility_spawnattrs_setdisclaim");
  if (disclaim) disclaim(&attr, 1);
  int err = posix_spawn(NULL, argv[1], NULL, &attr, argv + 1, environ);
  fprintf(stderr, "spawn: %s\n", strerror(err));
  return 71;
}
