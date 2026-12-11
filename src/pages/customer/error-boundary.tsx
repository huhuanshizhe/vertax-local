import { useEffect } from "react";
import { useRouteError } from "react-router-dom";
import { AlertCircle, RefreshCw } from "lucide-react";

export function CustomerErrorBoundary() {
  const error = useRouteError() as Error & { digest?: string };

  useEffect(() => {
    console.error("[Customer Error]", error);
  }, [error]);

  return (
    <div className="flex min-h-[400px] items-center justify-center p-8">
      <div className="max-w-md space-y-4 rounded-2xl border border-[#E7E0D3] bg-[#FFFCF6] p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-bold text-[#0B1B2B]">页面加载出错</h2>
        <p className="text-sm text-slate-500">
          服务暂时不可用，可能是网络波动或服务冷启动。请稍后重试。
        </p>
        {error?.digest ? (
          <p className="font-mono text-xs text-slate-400">Digest: {error.digest}</p>
        ) : null}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center gap-2 rounded-xl bg-[#D4AF37] px-5 py-2.5 text-sm font-medium text-[#0B1B2B] transition-colors hover:bg-[#D4B57A]"
        >
          <RefreshCw size={16} />
          重新加载
        </button>
      </div>
    </div>
  );
}
