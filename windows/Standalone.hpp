#pragma once
#include <bcrypt.h>
#include <compressapi.h>
#include <wofapi.h>
#include <memory>
#include <string>
#pragma comment(lib, "bcrypt.lib")
#pragma comment(lib, "cabinet.lib")

// Only compiled-in file names and digests are trusted. The application and the
// Node runtime have separate, content-addressed directories, so an update to
// the calendar need not unpack another copy of Node.
namespace standalone {
using std::wstring;
struct File {
    const wchar_t *name;
    DWORD offset, length;
    const char *digest;
};
#include "AtlasFiles.h"

inline bool directory(const wstring& path) {
    if (!CreateDirectoryW(path.c_str(), nullptr) && GetLastError()!=ERROR_ALREADY_EXISTS) return false;
    const DWORD flags=GetFileAttributesW(path.c_str());
    return flags!=INVALID_FILE_ATTRIBUTES && (flags & FILE_ATTRIBUTE_DIRECTORY) &&
        !(flags & FILE_ATTRIBUTE_REPARSE_POINT);
}
inline bool check(const File& file, const BYTE* data) {
    BYTE digest[32];
    if (BCryptHash(BCRYPT_SHA256_ALG_HANDLE,nullptr,0,const_cast<BYTE*>(data),
                   file.length,digest,sizeof(digest))<0) return false;
    constexpr char hex[]="0123456789abcdef";
    for (int i=0; i<32; ++i) {
        if (hex[digest[i]>>4]!=file.digest[2*i] || hex[digest[i]&15]!=file.digest[2*i+1]) return false;
    }
    return true;
}
inline bool matches(HANDLE f, const File& file, bool privateCopy=false) {
    BY_HANDLE_FILE_INFORMATION info{};
    bool ok=GetFileInformationByHandle(f,&info) && !info.nFileSizeHigh &&
        info.nFileSizeLow==file.length && !(info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) &&
        (!privateCopy || info.nNumberOfLinks==1);
    if (ok) {
        HANDLE map=CreateFileMappingW(f,nullptr,PAGE_READONLY,0,0,nullptr);
        auto bytes=map ? static_cast<const BYTE*>(MapViewOfFile(map,FILE_MAP_READ,0,0,0)) : nullptr;
        ok=bytes && check(file,bytes);
        if (bytes) UnmapViewOfFile(bytes);
        if (map) CloseHandle(map);
    }
    return ok;
}
inline bool valid(const wstring& path, const File& file) {
    HANDLE f=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
                         FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if (f==INVALID_HANDLE_VALUE) return false;
    const bool ok=matches(f,file);
    CloseHandle(f);
    return ok;
}

// Windows transparently pages in compressed executable blocks. Existing 1.7
// runtimes can be compacted in place. Never follow a link or change a shared
// file. If the OS or filesystem doesn't support this, use the regular file.
inline void compactRuntime(const wstring& path, const File& file) {
    if (GetCompressedFileSizeW(path.c_str(),nullptr)!=file.length) return;
    HANDLE f=CreateFileW(path.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,
                         FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if (f==INVALID_HANDLE_VALUE) return;
    wchar_t fs[32]{};
    if (GetVolumeInformationByHandleW(f,nullptr,0,nullptr,nullptr,nullptr,fs,_countof(fs)) &&
        !wcscmp(fs,L"NTFS") && matches(f,file,true)) {
        if (auto lib=LoadLibraryExW(L"wofutil.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32)) {
            auto apply=reinterpret_cast<decltype(&WofSetFileDataLocation)>(
                GetProcAddress(lib,"WofSetFileDataLocation"));
            WOF_FILE_COMPRESSION_INFO info{FILE_PROVIDER_COMPRESSION_XPRESS16K,0};
            if (apply) apply(f,WOF_PROVIDER_FILE,&info,sizeof(info));
            FreeLibrary(lib);
        }
    }
    CloseHandle(f);
}

inline bool writeFile(const wstring& path,const File& file,const BYTE* data) {
    if (!check(file,data)) return false;
    GUID id{};
    wchar_t token[40];
    if (FAILED(CoCreateGuid(&id)) || !StringFromGUID2(id,token,40)) return false;
    const auto tmp=path.substr(0,path.find_last_of(L"\\/")+1)+token+L".tmp";
    HANDLE out=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    if (out==INVALID_HANDLE_VALUE) return false;
    DWORD count=0;
    bool ok=WriteFile(out,data,file.length,&count,nullptr) && count==file.length;
    CloseHandle(out);
    if (ok && MoveFileExW(tmp.c_str(),path.c_str(),MOVEFILE_REPLACE_EXISTING)) return true;
    DeleteFileW(tmp.c_str());
    // A concurrent --snapshot may have finished publishing the same file.
    return valid(path,file);
}

template<size_t N>
bool prepare(const wstring& folder, int resource, const File (&files)[N]) {
    if (!directory(folder)) return false;
    const auto& last=files[N-1];
    const SIZE_T size=last.offset+last.length;
    std::unique_ptr<BYTE[]> data;
    for (auto& file:files) {
        auto path=folder+L"\\"+file.name;
        const auto slash=path.find_last_of(L'/');
        if (slash!=wstring::npos) {
            path[slash]=L'\\';
            if (!directory(path.substr(0,slash))) return false;
        }
        if (valid(path,file)) continue;
        if (!data) {
            HRSRC entry=FindResourceW(nullptr,MAKEINTRESOURCEW(resource),RT_RCDATA);
            if (!entry) return false;
            auto input=LockResource(LoadResource(nullptr,entry));
            const auto length=SizeofResource(nullptr,entry);
            data.reset(new(std::nothrow) BYTE[size]);
            DECOMPRESSOR_HANDLE decoder=nullptr;
            if (!data || !input || !CreateDecompressor(COMPRESS_ALGORITHM_LZMS,nullptr,&decoder)) return false;
            SIZE_T actual=0;
            const bool ok=Decompress(decoder,input,length,data.get(),size,&actual) && actual==size;
            CloseDecompressor(decoder);
            if (!ok) return false;
        }
        if (!writeFile(path,file,data.get()+file.offset)) return false;
    }
    return true;
}

inline bool initialize(const wstring& data,wstring& base,wstring& node) {
    const wstring runtime=data+L"\\runtime", app=data+L"\\app";
    const auto runtimeDir=runtime+L"\\"+runtimeId;
    const auto appDir=app+L"\\"+appId;
    if (!directory(data) || !directory(runtime) || !directory(app) ||
        !prepare(runtimeDir,201,runtimeFiles) || !prepare(appDir,202,appFiles)) return false;
    // Never resolve a user's Node executable or load external preload scripts.
    SetEnvironmentVariableW(L"NODE_OPTIONS",nullptr);
    SetEnvironmentVariableW(L"NODE_PATH",nullptr);
    SetEnvironmentVariableW(L"NODE_COMPILE_CACHE",nullptr);
    if (!SetEnvironmentVariableW(L"TOKEN_ATLAS_DATA_ROOT",data.c_str())) return false;
    node=runtimeDir+L"\\node.exe";
    for (const auto& file:runtimeFiles)
        if (!wcscmp(file.name,L"node.exe")) compactRuntime(node,file);
    base=appDir;
    return true;
}
} // namespace standalone
