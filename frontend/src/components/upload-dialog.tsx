import { useState } from "react";
import { AlertCircle, CheckCircle2, FileArchive, Link2, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

interface UploadSession {
  upload_id: string;
  chunk_size: number;
  total_chunks: number;
}

type UploadStatus = "pending" | "uploading" | "done" | "failed";

interface UploadItem {
  key: string;
  file: File;
  progress: number;
  status: UploadStatus;
  error?: string;
}

export function UploadDialog({
  open,
  onClose,
  onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [importing, setImporting] = useState(false);

  function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const next = Array.from(files).map((file, index) => ({
      key: `${Date.now()}-${index}-${file.name}`,
      file,
      progress: 0,
      status: "pending" as UploadStatus,
    }));
    setItems((previous) => [...previous, ...next]);
  }

  function update(key: string, patch: Partial<UploadItem>) {
    setItems((previous) =>
      previous.map((item) => (item.key === key ? { ...item, ...patch } : item))
    );
  }

  async function start() {
    if (busy) return;
    const pending = items.filter((item) => item.status !== "done");
    if (pending.length === 0) return;
    setBusy(true);
    let completed = 0;
    for (const item of pending) {
      update(item.key, { status: "uploading", progress: 0, error: undefined });
      try {
        const session = await post<UploadSession>("/uploads", {
          file_name: item.file.name,
          size: item.file.size,
        });
        for (let index = 0; index < session.total_chunks; index += 1) {
          const chunk = item.file.slice(
            index * session.chunk_size,
            (index + 1) * session.chunk_size
          );
          const form = new FormData();
          form.append("file", chunk, item.file.name);
          await api(`/uploads/${session.upload_id}/chunks/${index}`, {
            method: "PUT",
            body: form,
          });
          update(item.key, {
            progress: Math.round(((index + 1) / session.total_chunks) * 100),
          });
        }
        await post(`/uploads/${session.upload_id}/complete`);
        update(item.key, { status: "done", progress: 100 });
        completed += 1;
      } catch (error) {
        update(item.key, {
          status: "failed",
          error: error instanceof Error ? error.message : "上传失败",
        });
      }
    }
    setBusy(false);
    if (completed > 0) {
      toast.success(`已上传 ${completed} 个文件，正在自动识别`);
      onUploaded();
    }
  }

  async function importLink() {
    const url = linkUrl.trim();
    if (!url) return;
    setImporting(true);
    try {
      const result = await post<{ message: string }>("/links/import", { url });
      toast.success(result.message);
      setLinkUrl("");
      onUploaded();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "链接导入失败");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>上传软件</DialogTitle>
          <DialogDescription>
            文件会上传到收件箱，完成后自动扫描并识别名称、版本和图标。
          </DialogDescription>
        </DialogHeader>

        <label
          htmlFor="installer-upload-input"
          className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed bg-muted/30 px-6 py-8 text-center transition-colors hover:border-primary/50 hover:bg-muted/60"
        >
          <UploadCloud className="h-7 w-7 text-muted-foreground" />
          <span className="text-sm font-medium">点击选择安装包</span>
          <span className="text-xs text-muted-foreground">支持多选，EXE / MSI / APK / ZIP / DMG 等</span>
          <input
            id="installer-upload-input"
            type="file"
            multiple
            className="hidden"
            onChange={(event) => addFiles(event.currentTarget.files)}
          />
        </label>

        <div className="rounded-xl border bg-muted/20 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Link2 className="h-3.5 w-3.5" /> 或从链接导入
            <span className="font-normal text-muted-foreground">一次性下载，不建立更新监控</span>
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="https://example.com/app.dmg"
              className="h-9 flex-1"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !importing) void importLink();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              className="h-9"
              onClick={() => void importLink()}
              disabled={importing || !linkUrl.trim()}
            >
              {importing ? "下载中…" : "导入"}
            </Button>
          </div>
        </div>

        {items.length > 0 ? (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {items.map((item) => (
              <div key={item.key} className="rounded-lg border p-2.5">
                <div className="flex items-center gap-2">
                  <FileArchive className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium">
                    {item.file.name}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {formatBytes(item.file.size)}
                  </span>
                  {item.status === "done" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : item.status === "failed" ? (
                    <AlertCircle className="h-4 w-4 text-destructive" />
                  ) : item.status === "pending" ? (
                    <button
                      type="button"
                      title="移除"
                      disabled={busy}
                      onClick={() =>
                        setItems((previous) => previous.filter((entry) => entry.key !== item.key))
                      }
                    >
                      <X className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                  ) : null}
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full bg-primary transition-all",
                      item.status === "failed" && "bg-destructive"
                    )}
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
                {item.error ? (
                  <p className="mt-1 text-[10px] text-destructive">{item.error}</p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            关闭
          </Button>
          <Button onClick={start} disabled={busy || items.every((item) => item.status === "done")}>
            {busy ? "上传中…" : "开始上传"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
