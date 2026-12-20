// Tiny Windows x64 console entry point. Use the scanner's own directory
// even when the user launches it from Explorer, a shortcut, or another drive.
typedef unsigned short WCHAR;
typedef unsigned int DWORD;
typedef void *HANDLE;
typedef struct {
    DWORD size;
    WCHAR *reserved, *desktop, *title;
    DWORD x, y, width, height, cols, rows, fill, flags;
    unsigned short show, bytes;
    void *extra;
    HANDLE input, output, error;
} STARTUPINFOW;
typedef struct { HANDLE process, thread; DWORD pid, tid; } PROCESS_INFORMATION;

extern DWORD GetModuleFileNameW(HANDLE, WCHAR *, DWORD);
extern DWORD GetSystemDirectoryW(WCHAR *, DWORD);
extern int CreateProcessW(const WCHAR *, WCHAR *, void *, void *, int, DWORD,
                          void *, const WCHAR *, STARTUPINFOW *, PROCESS_INFORMATION *);
extern DWORD WaitForSingleObject(HANDLE, DWORD);
extern int GetExitCodeProcess(HANDLE, DWORD *);
extern int CloseHandle(HANDLE);
extern void ExitProcess(DWORD);

static WCHAR folder[32768], shell[32768];
static WCHAR args[] = L"cmd.exe /d /c .\\Scan.cmd";
static WCHAR suffix[] = L"\\cmd.exe";

void start(void) {
    STARTUPINFOW startup = {0};
    PROCESS_INFORMATION info;
    DWORD code = 1;
    DWORD n = GetModuleFileNameW(0, folder, 32768);
    if (!n || n >= 32768) ExitProcess(1);
    while (n && folder[n-1] != '\\') --n;
    folder[n] = 0;
    n = GetSystemDirectoryW(shell, 32768);
    if (!n || n >= 32758) ExitProcess(1);
    for (DWORD i = 0; i < sizeof(suffix) / sizeof(WCHAR); ++i) shell[n+i] = suffix[i];
    startup.size = sizeof(startup);
    if (CreateProcessW(shell, args, 0, 0, 0, 0, 0, folder, &startup, &info)) {
        CloseHandle(info.thread);
        WaitForSingleObject(info.process, 0xffffffff);
        GetExitCodeProcess(info.process, &code);
        CloseHandle(info.process);
    }
    ExitProcess(code);
}
