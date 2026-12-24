// Windows desktop host. The local service owns all account and sync logic.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <dwmapi.h>
#include <wrl.h>
#include <WebView2.h>
#include <string>
#include <algorithm>
#include <utility>
#ifdef ATLAS_STANDALONE
#include <future>
#include "Standalone.hpp"
#endif

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using std::wstring;

namespace {
constexpr wchar_t Title[] = L"Token Atlas";
constexpr UINT Tray = WM_APP + 1, Activate = WM_APP + 2, Error = WM_APP + 3;
constexpr UINT Open = 101, Phone = 102, Quit = 103;
constexpr COLORREF Surface = RGB(244,246,250);
HWND window;
HICON icon;
UINT taskbarCreated;
wstring base, address, profile, languageFile;
bool chinese = false;
const wchar_t* ui(const wchar_t* en, const wchar_t* zh) {
    return chinese ? zh : en;
}
bool ready, background, tray, pendingPhone, loading, failed, animate;
bool updating = false;
ULONGLONG started;
unsigned generation;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> view;

struct Handle {
    HANDLE value = nullptr;
    ~Handle() { close(); }
    void close() { if (value) CloseHandle(std::exchange(value,nullptr)); }
    Handle() = default;
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
};
Handle server, input, output;

wstring variable(const wchar_t* name) {
    DWORD n = GetEnvironmentVariableW(name,nullptr,0);
    if (!n) return {};
    wstring s(n,0);
    s.resize(GetEnvironmentVariableW(name,s.data(),n));
    return s;
}
#ifndef ATLAS_STANDALONE
wstring findNode() {
    auto path = variable(L"PATH") + L";";
    for (size_t start=0, end; (end=path.find(L';',start))!=wstring::npos; start=end+1) {
        auto dir = path.substr(start,end-start);
        if (dir.size()>=2 && dir.front()==L'"' && dir.back()==L'"') dir=dir.substr(1,dir.size()-2);
        // Like the previous launcher, don't search the working directory.
        if (dir.size()<3 || dir[1]!=L':' || (dir[2]!=L'\\' && dir[2]!=L'/')) continue;
        auto file = dir + L"\\node.exe";
        if (GetFileAttributesW(file.c_str())!=INVALID_FILE_ATTRIBUTES) return file;
    }
    return {};
}
#endif
int alert(const wstring& message) {
    MessageBoxW(window,message.c_str(),Title,MB_OK|MB_ICONWARNING|MB_SETFOREGROUND);
    return 1;
}
bool startService(const wstring& node,bool snapshot) {
    STARTUPINFOW si{sizeof(si)};
    PROCESS_INFORMATION pi{};
    SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
    Handle readIn, writeOut, errors;
    if (!snapshot) {
        // Child stdin doubles as a lifetime handle. Only the GUI owns the writer.
        if (!CreatePipe(&readIn.value,&input.value,&sa,0) ||
            !CreatePipe(&output.value,&writeOut.value,&sa,0) ||
            !SetHandleInformation(input.value,HANDLE_FLAG_INHERIT,0) ||
            !SetHandleInformation(output.value,HANDLE_FLAG_INHERIT,0)) return false;
        errors.value=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_WRITE|FILE_SHARE_READ,
                                 &sa,OPEN_EXISTING,0,nullptr);
        if (errors.value==INVALID_HANDLE_VALUE) return false;
        si.dwFlags=STARTF_USESTDHANDLES;
        si.hStdInput=readIn.value;
        si.hStdOutput=writeOut.value;
        si.hStdError=errors.value;
    }
    auto command = L"\"" + node + L"\" server.mjs " + (snapshot? L"--snapshot" : L"--desktop");
    if (!CreateProcessW(node.c_str(),command.data(),nullptr,nullptr,!snapshot,CREATE_NO_WINDOW,
                        nullptr,base.c_str(),&si,&pi)) return false;
    server.value=pi.hProcess;
    CloseHandle(pi.hThread);
    return true;
}

void removeTray() {
    if (!tray) return;
    NOTIFYICONDATAW item{sizeof(item)};
    item.hWnd=window;
    item.uID=1;
    Shell_NotifyIconW(NIM_DELETE,&item);
    tray=false;
}
bool addTray() {
    if (tray) return true;
    NOTIFYICONDATAW item{sizeof(item)};
    item.hWnd=window;
    item.uID=1;
    item.uFlags=NIF_MESSAGE|NIF_ICON|NIF_TIP;
    item.uCallbackMessage=Tray;
    item.hIcon=icon;
    wcscpy_s(item.szTip,ui(L"Token Atlas · Syncing in the background",L"Token Atlas · 后台同步中"));
    tray=Shell_NotifyIconW(NIM_ADD,&item)!=FALSE;
    return tray;
}
void trayMenu() {
    HMENU menu=CreatePopupMenu();
    AppendMenuW(menu,MF_STRING,Open,ui(L"Open Token Atlas",L"打开 Token Atlas"));
    AppendMenuW(menu,MF_STRING,Phone,ui(L"Show phone QR code",L"手机扫码访问"));
    AppendMenuW(menu,MF_SEPARATOR,0,nullptr);
    AppendMenuW(menu,MF_STRING,Quit,ui(L"Quit and stop syncing",L"退出并停止同步"));
    SetMenuDefaultItem(menu,Open,FALSE);
    POINT pt;
    GetCursorPos(&pt);
    SetForegroundWindow(window);
    TrackPopupMenu(menu,TPM_RIGHTBUTTON|TPM_BOTTOMALIGN,pt.x,pt.y,0,window,nullptr);
    PostMessageW(window,WM_NULL,0,0);
    DestroyMenu(menu);
}

void dropView() {
    ++generation;
    loading=false;
    view.Reset();
    if (controller) controller->Close();
    controller.Reset();
}
void resize() {
    if (!controller) return;
    // Keep the native loading indicator visible until the service is listening.
    if (!ready) { controller->put_IsVisible(FALSE); return; }
    const bool minimized=IsIconic(window)!=FALSE;
    BOOL visible=TRUE;
    controller->get_IsVisible(&visible);
    if (bool(visible)==minimized) {
        controller->put_IsVisible(!minimized);
        ComPtr<ICoreWebView2_19> memory;
        if (view && SUCCEEDED(view.As(&memory))) {
            memory->put_MemoryUsageTargetLevel(minimized
                ? COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                : COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
        }
    }
    if (minimized) return;
    RECT r;
    GetClientRect(window,&r);
    controller->put_Bounds(r);
}
void fail(const wchar_t* reason) {
    // Avoid nested message loops (especially modal dialogs) inside WebView callbacks.
    if (!failed) {
        failed=true;
        PostMessageW(window,Error,0,reinterpret_cast<LPARAM>(reason));
    }
}
void navigate() {
    if (!view || !ready) return;
    auto target=address + (pendingPhone ? L"#desktop-phone" : L"#desktop");
    pendingPhone=false;
    if (FAILED(view->Navigate(target.c_str()))) fail(ui(L"Could not open the local calendar. Restart Token Atlas.",L"无法打开本机日历，请重新启动 Token Atlas。"));
}
bool configureView(ICoreWebView2Controller* ctrl) {
    controller=ctrl;
    if (FAILED(controller->get_CoreWebView2(&view))) return false;
    ComPtr<ICoreWebView2Settings> settings;
    if (FAILED(view->get_Settings(&settings))) return false;
    settings->put_AreDevToolsEnabled(FALSE);
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_AreHostObjectsAllowed(FALSE);
    settings->put_IsWebMessageEnabled(FALSE);
    settings->put_IsStatusBarEnabled(FALSE);
    ComPtr<ICoreWebView2Settings3> shortcuts;
    if (SUCCEEDED(settings.As(&shortcuts))) shortcuts->put_AreBrowserAcceleratorKeysEnabled(FALSE);
    ComPtr<ICoreWebView2Controller2> colors;
    if (SUCCEEDED(controller.As(&colors))) colors->put_DefaultBackgroundColor({255,244,246,250});
    ComPtr<ICoreWebView2Controller4> drop;
    if (SUCCEEDED(controller.As(&drop))) drop->put_AllowExternalDrop(FALSE);

    // No web-to-native bridge, external navigation, popups or browser tabs.
    EventRegistrationToken token{};
    if (FAILED(view->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
        [](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* args)->HRESULT {
            LPWSTR raw=nullptr;
            args->get_Uri(&raw);
            wstring url=raw ? raw : L"";
            CoTaskMemFree(raw);
            auto path=url.substr(0,url.find(L'#'));
            return args->put_Cancel(path!=address && path!=address+L"snapshot" &&
                                    path.rfind(address+L"snapshot?",0)!=0);
        }).Get(),&token))) return false;
    if (FAILED(view->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
        [](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* args)->HRESULT {
            return args->put_Handled(TRUE);
        }).Get(),&token))) return false;
    // Mirror only the language flag so native startup errors use the same
    // language even when WebView2 or Node cannot start on the next launch.
    view->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
        [](ICoreWebView2* page, ICoreWebView2NavigationCompletedEventArgs*) -> HRESULT {
            return page->ExecuteScript(L"document.documentElement.lang === 'zh-CN'",
                Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
                [](HRESULT status,LPCWSTR result) -> HRESULT {
                    if (SUCCEEDED(status) && result && (!wcscmp(result,L"true") || !wcscmp(result,L"false"))) {
                        const bool updated = !wcscmp(result,L"true");
                        if (chinese != updated) {
                            chinese=updated;
                            WritePrivateProfileStringW(L"UI",L"Chinese",chinese ? L"1" : L"0",languageFile.c_str());
                        }
                    }
                    return S_OK;
                }).Get());
        }).Get(),&token);
    resize();
    navigate();
    return true;
}

void createView() {
    if (controller || loading || failed) return;
    loading=true;
    const unsigned id=++generation;
    const auto envResult=CreateCoreWebView2EnvironmentWithOptions(nullptr,profile.c_str(),nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
        [id](HRESULT result,ICoreWebView2Environment* env)->HRESULT {
            if (generation!=id) return S_OK;
            if (FAILED(result) || !env) {
                fail(ui(L"Install or repair the Microsoft Edge WebView2 Runtime and check that your user folder is writable.",L"请安装或修复 Microsoft Edge WebView2 运行时，并确认本机用户目录可写。"));
                return S_OK;
            }
            const auto status=env->CreateCoreWebView2Controller(window,
                Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                [id](HRESULT result,ICoreWebView2Controller* ctrl)->HRESULT {
                    if (generation!=id) {
                        if (ctrl) ctrl->Close();
                        return S_OK;
                    }
                    loading=false;
                    if (FAILED(result) || !ctrl || !configureView(ctrl))
                        fail(ui(L"Could not display the calendar. Check your WebView2 Runtime installation.",L"无法创建日历界面，请检查 WebView2 运行时。"));
                    return S_OK;
                }).Get());
            if (FAILED(status)) fail(ui(L"Could not initialize the calendar window. Restart Token Atlas.",L"无法初始化日历窗口，请重新启动。"));
            return S_OK;
        }).Get());
    if (FAILED(envResult)) fail(ui(L"Install the Microsoft Edge WebView2 Evergreen Runtime, then open Token Atlas again.",L"请先安装 Microsoft Edge WebView2 Evergreen 运行时，再打开 Token Atlas。"));
}
void show(bool phone) {
    pendingPhone|=phone;
    ShowWindow(window,IsIconic(window)?SW_RESTORE:SW_SHOW);
    SetForegroundWindow(window);
    if (!view) createView();
    else if (pendingPhone) navigate();
    if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
}
void pollService() {
    if (failed || !server.value) return;
    if (WaitForSingleObject(server.value,0)!=WAIT_TIMEOUT) {
        fail(ready ? ui(L"The local service stopped. Reopen Token Atlas.",L"本机同步服务已停止，请重新打开 Token Atlas。") :
#ifdef ATLAS_STANDALONE
            ui(L"Could not start the local service. Check that the port is free and your user folder is writable.",L"无法启动本机服务。请检查端口是否被占用，以及用户目录是否可写。"));
#else
            ui(L"Could not start the local service. Extract all files, check your Node.js version and make sure the port is free.",L"本机服务启动失败。请确认已完整解压、Node.js 版本可用，且端口未被其他程序或旧版 Token Atlas 占用。"));
#endif
        return;
    }
    if (!ready && GetTickCount64()-started>30000) {
        fail(ui(L"The local service timed out. Reopen Token Atlas.",L"本机服务启动超时，请重新打开 Token Atlas。"));
        return;
    }
    // Never navigate to an arbitrary service that occupied the port first.
    // Only accept a successful bind from the child process's private pipe.
    static std::string buffer;
    char block[256];
    DWORD count;
    while (PeekNamedPipe(output.value,nullptr,0,nullptr,&count,nullptr) && count>0) {
        if (!ReadFile(output.value,block,std::min<DWORD>(count,sizeof(block)),&count,nullptr) || !count) break;
        buffer.append(block,count);
        size_t end;
        while ((end=buffer.find('\n'))!=std::string::npos) {
            auto line=buffer.substr(0,end);
            buffer.erase(0,end+1);
            if (line.size() && line.back()=='\r') line.pop_back();
            if (!ready && line=="atlas:ready") {
                ready=true;
                SetTimer(window,1,1200,nullptr);
                resize();
                navigate();
            } else if (line=="atlas:background=1") {
                background=true;
                addTray();
            } else if (line=="atlas:background=0") {
                // Only a window previously hidden to the tray needs closing.
                // A new process can also be launched with SW_HIDE.
                if (background && !IsWindowVisible(window)) PostMessageW(window,WM_CLOSE,0,0);
                background=false;
                removeTray();
#ifdef ATLAS_STANDALONE
            } else if (line=="atlas:install" && ready && !updating) {
                // Acknowledge the verified update over the private pipe. The
                // bundled service swaps the EXE only after this window closes.
                DWORD written=0;
                constexpr char ack[]="apply\n";
                if (WriteFile(input.value,ack,sizeof(ack)-1,&written,nullptr) && written==sizeof(ack)-1) {
                    updating=true;
                    PostMessageW(window,WM_CLOSE,0,0);
                } else fail(ui(L"Could not restart Token Atlas.",L"无法重新启动 Token Atlas。"));
#endif
            }
        }
        if (buffer.size()>1024) buffer.clear();
    }
}
LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
    if (msg==taskbarCreated && taskbarCreated && background) {
        tray=false;
        if (!addTray()) show(false);
        return 0;
    }
    switch (msg) {
    case WM_TIMER:
        pollService();
        if (!ready && animate && !IsIconic(hwnd)) InvalidateRect(hwnd,nullptr,FALSE);
        return 0;
    case WM_SIZE:
        resize();
        return 0;
    case WM_MOVE:
        if (controller) controller->NotifyParentWindowPositionChanged();
        break;
    case WM_SETFOCUS:
        if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        return 0;
    case WM_GETMINMAXINFO: {
        auto& size=reinterpret_cast<MINMAXINFO*>(l)->ptMinTrackSize;
        size.x=std::min(MulDiv(800,GetDpiForWindow(hwnd),96),GetSystemMetrics(SM_CXSCREEN));
        size.y=std::min(MulDiv(520,GetDpiForWindow(hwnd),96),GetSystemMetrics(SM_CYSCREEN));
        return 0;
    }
    case WM_DPICHANGED: {
        auto r=reinterpret_cast<RECT*>(l);
        SetWindowPos(hwnd,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);
        return 0;
    }
    case WM_PAINT: {
        PAINTSTRUCT paint;
        HDC dc=BeginPaint(hwnd,&paint);
        if (!ready || !view) {
            RECT rect;
            GetClientRect(hwnd,&rect);
            int size=MulDiv(56,GetDpiForWindow(hwnd),96);
            DrawIconEx(dc,(rect.right-size)/2,(rect.bottom-size)/2,icon,size,size,0,nullptr,DI_NORMAL);
            if (animate && !ready) {
                const int x=rect.right/2-size, y=rect.bottom/2+size;
                const auto track=[&](int left,int width,COLORREF color) {
                    RECT r{left,y,left+width,y+std::max(3,size/16)};
                    SetDCBrushColor(dc,color);
                    FillRect(dc,&r,static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
                };
                const int step=int((GetTickCount64()-started)%1440);
                const int offset=MulDiv(std::min(step,1440-step),2*size-size/3,720);
                track(x,2*size,RGB(221,230,245));
                track(x+offset,size/3,RGB(30,100,247));
            }
        }
        EndPaint(hwnd,&paint);
        return 0;
    }
    case Tray:
        if (l==WM_LBUTTONUP) show(false);
        else if (l==WM_RBUTTONUP) trayMenu();
        return 0;
    case Activate:
        show(w!=0);
        return 0;
    case WM_COMMAND:
        if (LOWORD(w)==Open || LOWORD(w)==Phone) show(LOWORD(w)==Phone);
        if (LOWORD(w)==Quit) DestroyWindow(hwnd);
        return 0;
    case Error:
        alert(reinterpret_cast<const wchar_t*>(l));
        DestroyWindow(hwnd);
        return 0;
    case WM_CLOSE:
        pollService();
        if (background && !failed && addTray()) {
            ShowWindow(hwnd,SW_HIDE);
            // No hidden renderer or page polling in tray mode.
            dropView();
            InvalidateRect(hwnd,nullptr,TRUE);
        } else DestroyWindow(hwnd);
        return 0;
    case WM_DESTROY:
        KillTimer(hwnd,1);
        removeTray();
        dropView();
        input.close();
        PostQuitMessage(failed ? 1 : 0);
        return 0;
    }
    return DefWindowProcW(hwnd,msg,w,l);
}
int run(HINSTANCE instance,const wchar_t* args) {
    bool snapshot=wcscmp(args,L"--snapshot")==0;
    bool phone=wcscmp(args,L"--phone")==0;
    wchar_t path[32768];
    if (!GetModuleFileNameW(nullptr,path,_countof(path))) return 1;
#ifdef ATLAS_STANDALONE
    if (!SetEnvironmentVariableW(L"TOKEN_ATLAS_EXECUTABLE",snapshot ? nullptr : path)) return 1;
#else
    SetEnvironmentVariableW(L"TOKEN_ATLAS_EXECUTABLE",nullptr);
#endif
    base=path;
    base.resize(base.find_last_of(L'\\'));
    auto port=variable(L"TOKEN_ATLAS_PORT");
    if (port.empty()) port=L"43721";
    if (port.size()>5 || port.find_first_not_of(L"0123456789")!=wstring::npos ||
        port[0]==L'0' || _wtoi(port.c_str())>65535) return alert(ui(L"Check the port number in TOKEN_ATLAS_PORT.",L"请检查 TOKEN_ATLAS_PORT 端口号。"));
    address=L"http://127.0.0.1:"+port+L"/";
    wstring className=L"TokenAtlas.Desktop."+port;
    Handle instanceLock;
    if (!snapshot) {
        instanceLock.value=CreateMutexW(nullptr,FALSE,(L"Local\\"+className).c_str());
        if (instanceLock.value && GetLastError()==ERROR_ALREADY_EXISTS) {
            for (int i=0;i<160;++i) {
                if (auto other=FindWindowW(className.c_str(),Title)) {
                    DWORD pid;
                    GetWindowThreadProcessId(other,&pid);
                    AllowSetForegroundWindow(pid);
                    PostMessageW(other,Activate,phone,0);
                    return 0;
                }
                Sleep(50);
            }
            return alert(ui(L"Token Atlas is starting or closing. Try again in a moment.",L"已有 Token Atlas 正在启动或退出，请稍后再试。"));
        }
    }
    PWSTR data=nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&data)))
        return snapshot ? 1 : alert(ui(L"Could not locate the local app data folder.",L"找不到本机应用数据目录。"));
    wstring userDir=wstring(data)+L"\\Token Atlas";
    CoTaskMemFree(data);
#ifdef ATLAS_STANDALONE
    const auto custom=variable(L"TOKEN_ATLAS_PORTABLE_DATA");
    if (!custom.empty()) {
        if (custom.size()<4 || custom[1]!=L':' || custom[2]!=L'\\') return 1;
        userDir=custom;
    }
#endif
    if (!snapshot) {
        profile=userDir+L"\\WebView2\\"+port;
        languageFile=profile+L"\\atlas-ui.ini";
        chinese=GetPrivateProfileIntW(L"UI",L"Chinese",0,languageFile.c_str())==1;
        LPWSTR runtime=nullptr;
        const HRESULT available=GetAvailableCoreWebView2BrowserVersionString(nullptr,&runtime);
        const bool present=SUCCEEDED(available) && runtime && *runtime;
        CoTaskMemFree(runtime);
        if (!present) {
            if (MessageBoxW(nullptr,ui(L"Token Atlas needs Microsoft Edge WebView2. Open Microsoft's download page?",
                                      L"此电脑缺少 Microsoft Edge WebView2。是否打开微软官方下载页？"),
                           Title,MB_YESNO|MB_ICONINFORMATION)==IDYES)
                ShellExecuteW(nullptr,L"open",L"https://developer.microsoft.com/microsoft-edge/webview2/",nullptr,nullptr,SW_SHOWNORMAL);
            return 1;
        }
    }
#ifdef ATLAS_STANDALONE
    wstring node;
    if (snapshot && !standalone::initialize(userDir,base,node)) return 1;
#else
    auto node=findNode();
    if (node.empty()) return snapshot ? 1 : alert(ui(L"Node.js was not found. Install Node.js 24 LTS or Node.js 22.15 or later in the 22.x series.",L"找不到 Node.js，请安装 Node.js 24 LTS 或 22.15 以上的 22 系列版本。"));
    if (GetFileAttributesW((base+L"\\server.mjs").c_str())==INVALID_FILE_ATTRIBUTES)
        return snapshot ? 1 : alert(ui(L"Extract the entire ZIP. Keep server.mjs, lib and web next to Token Atlas.exe.",L"请完整解压 Token Atlas，保留同目录中的 server.mjs、lib 和 web 文件。"));
#endif
    if (snapshot) {
        if (!startService(node,true)) return 1;
        WaitForSingleObject(server.value,INFINITE);
        DWORD code=1;
        GetExitCodeProcess(server.value,&code);
        return int(code);
    }
    taskbarCreated=RegisterWindowMessageW(L"TaskbarCreated");
    icon=LoadIconW(instance,MAKEINTRESOURCEW(101));
    WNDCLASSW cls{};
    cls.hInstance=instance;
    cls.lpfnWndProc=windowProc;
    cls.hCursor=LoadCursorW(nullptr,IDC_ARROW);
    cls.hIcon=icon;
    cls.lpszClassName=className.c_str();
    cls.hbrBackground=CreateSolidBrush(Surface);
    if (!RegisterClassW(&cls)) return alert(ui(L"Could not register the Token Atlas window.",L"无法注册应用窗口。"));
    RECT area;
    SystemParametersInfoW(SPI_GETWORKAREA,0,&area,0);
    int dpi=GetDpiForSystem();
    int width=std::min<int>(area.right-area.left,MulDiv(1200,dpi,96));
    int height=std::min<int>(area.bottom-area.top,MulDiv(880,dpi,96));
    window=CreateWindowExW(0,className.c_str(),Title,WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,
        (area.left+area.right-width)/2,(area.top+area.bottom-height)/2,width,height,
        nullptr,nullptr,instance,nullptr);
    if (!window) return alert(ui(L"Could not create the Token Atlas window.",L"无法创建应用窗口。"));
    DwmSetWindowAttribute(window,DWMWA_CAPTION_COLOR,&Surface,sizeof(Surface));
    const auto startError=ui(L"Could not start the local service. Check file permissions.",L"无法启动本机服务，请检查文件权限。");
#ifdef ATLAS_STANDALONE
    // Warm up WebView2 in parallel with first-run extraction. Only the UI thread
    // starts the service, so closing during extraction cannot leave a child behind.
    std::future<bool> preparing;
    try {
        preparing=std::async(std::launch::async,[&] { return standalone::initialize(userDir,base,node); });
    } catch (...) { return alert(startError); }
#else
    if (!startService(node,false)) return alert(startError);
#endif
    BOOL enabled=TRUE;
    SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,&enabled,0);
    animate=enabled!=FALSE;
    started=GetTickCount64();
    SetTimer(window,1,40,nullptr);
    show(phone);
    MSG msg{};
    while (GetMessageW(&msg,nullptr,0,0)>0) {
#ifdef ATLAS_STANDALONE
        if (!failed && msg.hwnd==window && msg.message==WM_TIMER && preparing.valid() &&
            preparing.wait_for(std::chrono::seconds(0))==std::future_status::ready) {
            bool ok=false;
            try { ok=preparing.get(); } catch (...) { ok=false; }
            if (!ok) fail(ui(L"Could not prepare Token Atlas. Check free disk space and permissions, then reopen the app.",
                             L"无法准备运行文件，请检查磁盘空间和用户目录权限后重新打开。"));
            else if (!startService(node,false)) fail(startError);
            started=GetTickCount64();
        }
#endif
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (!updating && server.value) WaitForSingleObject(server.value,2500);
    return int(msg.wParam);
}
} // namespace

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,LPWSTR command,int) {
    if (FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED))) return 1;
    int result=run(instance,command);
    CoUninitialize();
    return result;
}
