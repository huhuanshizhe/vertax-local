'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Clock3, FileClock, History, MoreHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getAppTimeZone } from '@/lib/timezone';

export type CompanyVersionPanelItem = {
  id: string;
  versionName: string;
  status: string;
  source: string;
  changeNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  isCurrent: boolean;
  isLatest: boolean;
};

export type SelectedVersionTarget =
  | { kind: 'latest' }
  | { kind: 'current' }
  | { kind: 'history'; id: string };

interface CompanyVersionPanelProps {
  versions: CompanyVersionPanelItem[];
  latestVersionId: string | null;
  currentVersionId: string | null;
  hasCurrentProfile: boolean;
  selectedTarget: SelectedVersionTarget | null;
  canActivateSelected: boolean;
  isActivating: boolean;
  isResetting: boolean;
  deletingVersionId: string | null;
  onSelectLatest: () => void;
  onSelectCurrent: () => void;
  onSelectHistory: (versionId: string) => void;
  onActivateSelected: () => void;
  onResetProfile: () => void | Promise<void>;
  onDeleteVersion: (version: CompanyVersionPanelItem) => void | Promise<void>;
}

function formatTime(date: Date) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: getAppTimeZone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function statusLabel(status: string, source: string) {
  return status === 'draft' && source === 'manual' ? '草稿' : null;
}

function isActiveTarget(target: SelectedVersionTarget | null, next: SelectedVersionTarget) {
  if (!target) return false;
  if (target.kind !== next.kind) return false;
  if (target.kind !== 'history' || next.kind !== 'history') return true;
  return target.id === next.id;
}

export function CompanyVersionPanel({
  versions,
  latestVersionId,
  currentVersionId,
  hasCurrentProfile,
  selectedTarget,
  canActivateSelected,
  isActivating,
  isResetting,
  deletingVersionId,
  onSelectLatest,
  onSelectCurrent,
  onSelectHistory,
  onActivateSelected,
  onResetProfile,
  onDeleteVersion,
}: CompanyVersionPanelProps) {
  const [pendingDeleteVersion, setPendingDeleteVersion] = useState<CompanyVersionPanelItem | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const latestVersion = latestVersionId ? versions.find((version) => version.id === latestVersionId) ?? null : null;
  const currentVersion = currentVersionId ? versions.find((version) => version.id === currentVersionId) ?? null : null;
  const showLatestCard = Boolean(latestVersion && latestVersionId !== currentVersionId);
  const historyVersions = versions;
  const deletingCurrentHistory = pendingDeleteVersion?.id === currentVersionId;

  const deleteDescription = useMemo(() => {
    if (!pendingDeleteVersion) return '';
    if (deletingCurrentHistory) {
      return '删除后，当前版本内容仍继续生效，但历史列表中将不再保留这条记录，也不会再有对应历史高亮。';
    }
    return '删除后，这个历史版本将无法恢复。';
  }, [deletingCurrentHistory, pendingDeleteVersion]);

  const cardClass = (isActive: boolean, clickable = false) => [
    'w-full rounded-2xl border p-3 text-left transition-colors',
    clickable ? 'cursor-pointer' : '',
    isActive ? 'border-[#D4AF37] bg-[#FFF7E2]' : 'border-[#E7E0D3] bg-[#FFFCF6] hover:border-[#D4AF37]/40',
  ].join(' ');

  const historyCardClass = (isActive: boolean) => [
    'relative w-full rounded-2xl border px-4 py-3 text-left transition-colors',
    isActive ? 'border-[#D4AF37] bg-[#FFF7E2]' : 'border-[#E7E0D3] bg-[#FFFCF6] hover:border-[#D4AF37]/40',
  ].join(' ');

  const renderDraftBadge = (status: string, source: string) => {
    const label = statusLabel(status, source);
    if (!label) return null;

    return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{label}</span>;
  };

  return (
    <>
      <div className="sticky top-20 self-start flex max-h-[calc(100vh-6rem)] flex-col overflow-hidden rounded-2xl border border-[#E7E0D3] bg-[#FFFCF6] p-4">
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0B1B2B]">版本管理</h3>
            <p className="text-xs text-slate-500">最新版本、当前版本与历史版本</p>
          </div>
          <button
            type="button"
            onClick={onActivateSelected}
            disabled={!canActivateSelected || isActivating}
            className="w-full rounded-xl bg-[#0B1B2B] px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isActivating ? '设置中...' : '设为当前版本'}
          </button>
        </div>

        <div className="mt-3 space-y-3">
          {showLatestCard && latestVersion && (
            <button type="button" onClick={onSelectLatest} className={cardClass(isActiveTarget(selectedTarget, { kind: 'latest' }), true)}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-[#0B1B2B]">
                  <Sparkles size={15} className="text-[#D4AF37]" />
                  最新版本
                </div>
                {renderDraftBadge(latestVersion.status, latestVersion.source)}
              </div>
              <div className="mt-2 text-sm font-medium text-[#0B1B2B]">{latestVersion.versionName}</div>
              <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                <Clock3 size={12} />
                {formatTime(latestVersion.createdAt)}
              </div>
            </button>
          )}

          {hasCurrentProfile && (
            <button type="button" onClick={onSelectCurrent} className={cardClass(isActiveTarget(selectedTarget, { kind: 'current' }), true)}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-[#0B1B2B]">
                  <FileClock size={15} className="text-[#D4AF37]" />
                  当前版本
                </div>
                <div className="flex items-center gap-2">
                  {currentVersion ? renderDraftBadge(currentVersion.status, currentVersion.source) : null}
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">生效中</span>
                </div>
              </div>
              <div className="mt-2 text-sm font-medium text-[#0B1B2B]">{currentVersion?.versionName || '当前版本已脱离历史记录'}</div>
              <div className="mt-1 text-xs text-slate-500">
                {currentVersion ? formatTime(currentVersion.createdAt) : '删除对应历史后，当前内容仍继续生效'}
              </div>
            </button>
          )}
        </div>

        <div className="mt-4 flex min-h-0 flex-1 flex-col space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-slate-500">
            <History size={12} />
            版本历史
          </div>

          <div className="min-h-0 space-y-2 overflow-y-auto pr-1">
            {historyVersions.map((version) => (
              <div key={version.id} className={`${historyCardClass(isActiveTarget(selectedTarget, { kind: 'history', id: version.id }))} group`}>
                <button type="button" onClick={() => onSelectHistory(version.id)} className="min-w-0 pr-10 text-left cursor-pointer">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="truncate text-sm font-medium text-[#0B1B2B]">{version.versionName}</div>
                        {renderDraftBadge(version.status, version.source)}
                      </div>
                      <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                        <Clock3 size={12} />
                        {formatTime(version.createdAt)}
                      </div>
                      {version.changeNote && <p className="mt-2 text-xs leading-5 text-slate-500">{version.changeNote}</p>}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`删除版本 ${version.versionName}`}
                  title={deletingVersionId === version.id ? '删除中...' : '删除版本'}
                  onClick={() => setPendingDeleteVersion(version)}
                  disabled={deletingVersionId === version.id}
                  className={[
                    'absolute bottom-3 right-3 inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition cursor-pointer',
                    'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-50 hover:text-red-500',
                    deletingVersionId === version.id ? 'opacity-100' : '',
                    deletingVersionId === version.id ? 'cursor-wait' : '',
                  ].join(' ')}
                >
                  {deletingVersionId === version.id ? <MoreHorizontal size={14} /> : <Trash2 size={14} />}
                </button>
              </div>
            ))}

            {historyVersions.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[#E7E0D3] px-3 py-6 text-center text-sm text-slate-500">
                暂无版本历史
              </div>
            )}
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-red-100 bg-red-50/70 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 text-red-500" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-red-600">重置企业档案</div>
              <p className="mt-1 text-xs leading-5 text-red-500">清空当前企业档案与版本历史</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResetDialogOpen(true)}
            disabled={isResetting}
            className="mt-3 w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-600 transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isResetting ? '重置中...' : '重置企业档案'}
          </button>
        </div>
      </div>

      <Dialog open={Boolean(pendingDeleteVersion)} onOpenChange={(open) => !open && setPendingDeleteVersion(null)}>
        <DialogContent className="max-w-md rounded-3xl border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="overflow-hidden rounded-3xl">
            <div className="border-b border-[#EFE5D2] bg-[linear-gradient(135deg,#FFF8E8_0%,#FFFDF8_100%)] px-6 py-5">
              <div className="flex items-start gap-4">
                <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${deletingCurrentHistory ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-600'}`}>
                  <AlertTriangle size={18} />
                </div>
                <DialogHeader className="gap-2 text-left">
                  <DialogTitle className="text-base text-[#0B1B2B]">
                    {deletingCurrentHistory ? '删除当前版本对应历史？' : '删除这个历史版本？'}
                  </DialogTitle>
                  <DialogDescription className="text-sm leading-6 text-slate-600">
                    {deleteDescription}
                  </DialogDescription>
                </DialogHeader>
              </div>
            </div>

            <div className="px-6 py-5">
              <div className="rounded-2xl border border-[#EFE5D2] bg-white/80 px-4 py-3">
                <div className="text-xs uppercase tracking-[0.14em] text-slate-400">目标版本</div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#0B1B2B]">{pendingDeleteVersion?.versionName}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {pendingDeleteVersion ? formatTime(pendingDeleteVersion.createdAt) : ''}
                    </div>
                  </div>
                  {pendingDeleteVersion ? renderDraftBadge(pendingDeleteVersion.status, pendingDeleteVersion.source) : null}
                </div>
              </div>
            </div>

            <DialogFooter className="border-t border-[#EFE5D2] bg-[#FFFCF6] px-6 py-4 sm:justify-end">
              <Button variant="outline" className="cursor-pointer" onClick={() => setPendingDeleteVersion(null)} disabled={Boolean(deletingVersionId)}>
                取消
              </Button>
              <Button
                variant="destructive"
                className="cursor-pointer"
                disabled={!pendingDeleteVersion || Boolean(deletingVersionId)}
                onClick={async () => {
                  if (!pendingDeleteVersion) return;
                  const versionToDelete = pendingDeleteVersion;
                  setPendingDeleteVersion(null);
                  await onDeleteVersion(versionToDelete);
                }}
              >
                {deletingVersionId === pendingDeleteVersion?.id ? '删除中...' : '确认删除'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={resetDialogOpen} onOpenChange={(open) => {
        setResetDialogOpen(open);
        if (!open) {
          setResetConfirmText('');
        }
      }}>
        <DialogContent className="max-w-md rounded-3xl border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="overflow-hidden rounded-3xl">
            <div className="border-b border-[#EFE5D2] bg-[linear-gradient(135deg,#FFF3F2_0%,#FFFDF8_100%)] px-6 py-5">
              <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-100 text-red-600">
                  <AlertTriangle size={18} />
                </div>
                <DialogHeader className="gap-2 text-left">
                  <DialogTitle className="text-base text-[#0B1B2B]">确认重置企业档案？</DialogTitle>
                  <DialogDescription className="text-sm leading-6 text-slate-600">
                    该操作会删除当前企业档案内容和全部版本历史。请输入“重置企业档案”后才能继续。
                  </DialogDescription>
                </DialogHeader>
              </div>
            </div>

            <div className="px-6 py-5">
              <input
                value={resetConfirmText}
                onChange={(event) => setResetConfirmText(event.target.value)}
                placeholder="输入：重置企业档案"
                className="w-full rounded-2xl border border-[#E7E0D3] bg-white px-4 py-3 text-sm text-[#0B1B2B] outline-none"
              />
            </div>

            <DialogFooter className="border-t border-[#EFE5D2] bg-[#FFFCF6] px-6 py-4 sm:justify-end">
              <Button variant="outline" className="cursor-pointer" onClick={() => setResetDialogOpen(false)} disabled={isResetting}>
                取消
              </Button>
              <Button
                variant="destructive"
                className="cursor-pointer"
                disabled={resetConfirmText !== '重置企业档案' || isResetting}
                onClick={async () => {
                  const confirmed = window.confirm('确认执行重置企业档案？该操作将清空当前企业档案与版本历史，且不可恢复。');
                  if (!confirmed) return;
                  await onResetProfile();
                  setResetDialogOpen(false);
                  setResetConfirmText('');
                }}
              >
                {isResetting ? '重置中...' : '确认重置'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}