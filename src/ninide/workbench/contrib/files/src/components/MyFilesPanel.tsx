/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { localize } from "@ninide/nls";
import { ChevronDownIcon } from "@ninide/ui-primitives/icons";
import { openPaths } from "@ninide/platform/electron-api";
import {
  SearchIcon,
  AddIcon,
  FolderOpenIcon,
  MyFilesIconV2,
  BookIcon,
  RefreshCwIcon,
} from "@ninide/ui-primitives/icons";
import { FileText, FileSpreadsheet, FileImage, FileCode, Film, Music, Globe, File, FolderOpen } from "lucide-react";
import { formatFileSize, inferFileTypeFromExt, relativeTime, type FileType, type LocalFileItem } from "@ninide/platform/files/file-utils";
import { Skeleton } from "@ninide/ui-primitives";

function FileTypeIcon({ type, size = 16 }: { type: FileType; size?: number }) {
  switch (type) {
    case "folder": return <FolderOpen size={size} />;
    case "document": case "markdown": return <FileText size={size} />;
    case "spreadsheet": return <FileSpreadsheet size={size} />;
    case "image": return <FileImage size={size} />;
    case "code": return <FileCode size={size} />;
    case "video": return <Film size={size} />;
    case "audio": return <Music size={size} />;
    case "website": return <Globe size={size} />;
    default: return <File size={size} />;
  }
}

const FILE_TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "All Types" },
  { value: "document", label: "Documents" },
  { value: "markdown", label: "Markdown" },
  { value: "spreadsheet", label: "Spreadsheets" },
  { value: "image", label: "Images" },
  { value: "code", label: "Code" },
  { value: "pdf", label: "PDF" },
  { value: "other", label: "Other" },
];

interface MyFilesPanelProps {
  cwd?: string;
  onToast?: (msg: string) => void;
}

export function MyFilesPanel({ cwd, onToast }: MyFilesPanelProps) {
  const [tab, setTab] = useState<"artifacts" | "local">("artifacts");
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [filterOpen, setFilterOpen] = useState(false);

  return (
    <div className="myfiles-panel">
      <div className="myfiles-header">
        <h2 className="myfiles-title">{localize("files.myFiles.title", "My Files")}</h2>
        <p className="myfiles-subtitle">
          {localize("files.myFiles.subtitle", "Quickly inspect task artifacts and upload files to cloud storage for cross-project access.")}
        </p>
      </div>

      <div className="myfiles-tabs">
        <button
          className={`myfiles-tab ${tab === "artifacts" ? "myfiles-tab--active" : ""}`}
          onClick={() => setTab("artifacts")}
        >
          <BookIcon size="sm" /> {localize("files.myFiles.artifactsTab", "Task Artifacts")}
        </button>
        <button
          className={`myfiles-tab ${tab === "local" ? "myfiles-tab--active" : ""}`}
          onClick={() => setTab("local")}
        >
          <FolderOpenIcon size="sm" /> {localize("files.myFiles.localTab", "Local Files")}
        </button>
      </div>

      <div className="myfiles-toolbar">
        <div className="myfiles-filter-wrap">
          <button
            className="myfiles-filter-btn"
            onClick={() => setFilterOpen(!filterOpen)}
          >
            {localize("files.myFiles.allTypes", "All Types")} <ChevronDownIcon size="sm" style={{ verticalAlign: "text-bottom" }} />
          </button>
          {filterOpen && (
            <div className="myfiles-filter-dropdown">
              {FILE_TYPE_FILTERS.map((f) => (
                <button
                  key={f.value}
                  className={`myfiles-filter-option ${typeFilter === f.value ? "myfiles-filter-option--active" : ""}`}
                  onClick={() => { setTypeFilter(f.value); setFilterOpen(false); }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="myfiles-search">
          <SearchIcon size="sm" />
          <input
            type="text"
            placeholder={localize("files.myFiles.searchPlaceholder", "Search files, tasks, or workspaces")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="myfiles-body">
        {tab === "artifacts" ? (
          <ArtifactsTab
            cwd={cwd}
            searchQuery={searchQuery}
            typeFilter={typeFilter}
            onToast={onToast}
          />
        ) : (
          <LocalFilesTab
            cwd={cwd}
            searchQuery={searchQuery}
            typeFilter={typeFilter}
            onToast={onToast}
          />
        )}
      </div>
    </div>
  );
}

function ArtifactsTab({
  cwd,
  searchQuery,
  typeFilter,
  onToast,
}: {
  cwd?: string;
  searchQuery: string;
  typeFilter: string;
  onToast?: (msg: string) => void;
}) {
  const [entries, setEntries] = useState<LocalFileItem[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setEntries([]);
    } catch (e) {
      onToast?.(localize("files.myFiles.artifactsLoadFailed", "Failed to load task artifacts: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setLoading(false);
    }
  }, [cwd, onToast]);

  useEffect(() => { reload(); }, [reload]);

  const filtered = entries.filter((e) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!e.path.toLowerCase().includes(q) && !(e.content ?? "").toLowerCase().includes(q))
        return false;
    }
    if (typeFilter !== "all") {
      const ft = inferFileTypeFromExt(e.path);
      if (ft !== typeFilter) return false;
    }
    return true;
  });

  if (loading) {
    return (
      <div className="myfiles-empty" role="status" aria-busy="true">
        <Skeleton count={4} height={24} />
      </div>
    );
  }

  if (filtered.length === 0) {
    return (
      <div className="myfiles-empty">
        <MyFilesIconV2 size="xl" />
        <p>{localize("files.myFiles.empty", "No files")}</p>
        <button className="myfiles-empty-btn" onClick={reload}>
          <RefreshCwIcon size="sm" /> {localize("common.refresh", "Refresh")}
        </button>
      </div>
    );
  }

  return (
    <div className="myfiles-table">
      <div className="myfiles-table-head">
        <span className="myfiles-col-name">{localize("files.myFiles.colName", "Name")}</span>
        <span className="myfiles-col-type">{localize("files.myFiles.colType", "Type")}</span>
        <span className="myfiles-col-scope">{localize("files.myFiles.colScope", "Scope")}</span>
      </div>
      {filtered.map((entry) => {
        const ft = inferFileTypeFromExt(entry.path);
        return (
          <div
            key={`${entry.scope}/${entry.path}`}
            className="myfiles-row"
            title={(entry.content ?? "").slice(0, 200)}
          >
            <span className="myfiles-col-name">
              <FileTypeIcon type={ft} size={18} />
              <span className="myfiles-row-name">{entry.path}</span>
            </span>
            <span className="myfiles-col-type">{ft}</span>
            <span className="myfiles-col-scope">
              {entry.scope === "global" ? localize("files.myFiles.scopeGlobal", "Global") : localize("files.myFiles.scopeWorkspace", "Workspace")}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function LocalFilesTab({
  cwd,
  searchQuery,
  typeFilter,
  onToast,
}: {
  cwd?: string;
  searchQuery: string;
  typeFilter: string;
  onToast?: (msg: string) => void;
}) {
  const [files, setFiles] = useState<LocalFileItem[]>([]);
  const [breadcrumb, setBreadcrumb] = useState<string[]>([]);
  const [loading, setLoading] = useState(Boolean(cwd));
  const currentDir = breadcrumb.length > 0 ? breadcrumb[breadcrumb.length - 1] : (cwd || "");

  const loadDir = useCallback(async (dir: string) => {
    if (!dir) return;
    setLoading(true);
    try {
      const { invoke } = await import("@ninide/platform/electron-api");
      const entries: Array<{
        name: string;
        path: string;
        is_dir: boolean;
        size: number;
        modified_at: number;
      }> = await invoke("shellfs:browse-directory", { path: dir });
      const items: LocalFileItem[] = entries.map((e) => ({
        name: e.name,
        path: e.path,
        isDir: e.is_dir,
        size: e.size,
        modifiedAt: e.modified_at,
        type: inferFileTypeFromExt(e.name, e.is_dir),
      }));
      items.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      setFiles(items);
    } catch {
      setFiles([]);
      onToast?.(localize("files.myFiles.browseDirUnsupported", "This feature requires the browse_directory command"));
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (currentDir) loadDir(currentDir);
  }, [currentDir, loadDir]);

  const handleEnterFolder = (path: string) => {
    setBreadcrumb((prev) => [...prev, path]);
  };

  const handleBreadcrumbClick = (index: number) => {
    setBreadcrumb((prev) => prev.slice(0, index + 1));
  };

  const handlePickFiles = async () => {
    try {
      const paths = await openPaths({ multiple: true });
      if (paths.length === 0) return;
      onToast?.(localize("files.myFiles.selectedCount", "Selected {0} files", paths.length));
    } catch {
      onToast?.(localize("files.myFiles.pickerUnavailable", "File picker is unavailable"));
    }
  };

  const filtered = files.filter((f) => {
    if (searchQuery) {
      if (!f.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    }
    if (typeFilter !== "all" && !f.isDir) {
      if (f.type !== typeFilter) return false;
    }
    return true;
  });

  return (
    <div className="myfiles-local">
      <div className="myfiles-local-toolbar">
        <button className="myfiles-action-btn" onClick={handlePickFiles}>
          <AddIcon size="sm" /> {localize("files.myFiles.uploadFile", "Upload File")}
        </button>
        <button className="myfiles-action-btn" onClick={() => loadDir(currentDir)}>
          <RefreshCwIcon size="sm" /> {localize("common.refresh", "Refresh")}
        </button>
      </div>

      {breadcrumb.length > 0 && (
        <div className="myfiles-breadcrumb">
          <button
            className="myfiles-breadcrumb-item"
            onClick={() => setBreadcrumb([])}
          >
            {localize("files.myFiles.rootDir", "Root")}
          </button>
          {breadcrumb.map((p, i) => {
            const name = p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
            return (
              <span key={i}>
                <span className="myfiles-breadcrumb-sep">/</span>
                <button
                  className="myfiles-breadcrumb-item"
                  onClick={() => handleBreadcrumbClick(i)}
                >
                  {name}
                </button>
              </span>
            );
          })}
        </div>
      )}

      {loading && (
        <div className="myfiles-empty" role="status" aria-busy="true">
          <Skeleton count={4} height={24} />
        </div>
      )}

      {!loading && !currentDir && (
        <div className="myfiles-empty">
          <FolderOpenIcon size="xl" />
          <p>{localize("files.myFiles.selectWorkspace", "Select a workspace directory first")}</p>
        </div>
      )}

      {!loading && currentDir && filtered.length === 0 && (
        <div className="myfiles-empty">
          <MyFilesIconV2 size="xl" />
          <p>{localize("files.myFiles.empty", "No files")}</p>
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="myfiles-table">
          <div className="myfiles-table-head">
            <span className="myfiles-col-name">{localize("files.myFiles.colName", "Name")}</span>
            <span className="myfiles-col-type">{localize("files.myFiles.colType", "Type")}</span>
            <span className="myfiles-col-time">{localize("files.myFiles.colUpdated", "Updated")}</span>
            <span className="myfiles-col-size">{localize("files.myFiles.colSize", "Size")}</span>
          </div>
          {filtered.map((file) => (
            <div
              key={file.path}
              className={`myfiles-row ${file.isDir ? "myfiles-row--folder" : ""}`}
              onClick={() => file.isDir && handleEnterFolder(file.path)}

              role={file.isDir ? "button" : undefined}
              tabIndex={file.isDir ? 0 : undefined}
              onKeyDown={
                file.isDir
                  ? (e) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      handleEnterFolder(file.path);
                    }
                  : undefined
              }
            >
              <span className="myfiles-col-name">
                <FileTypeIcon type={file.type} size={18} />
                <span className="myfiles-row-name">{file.name}</span>
              </span>
              <span className="myfiles-col-type">
                {file.isDir ? localize("files.myFiles.folderType", "Folder") : file.type}
              </span>
              <span className="myfiles-col-time">
                {relativeTime(file.modifiedAt)}
              </span>
              <span className="myfiles-col-size">
                {file.isDir ? "-" : formatFileSize(file.size)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
