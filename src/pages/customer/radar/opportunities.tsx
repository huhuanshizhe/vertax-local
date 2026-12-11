import { Link } from "react-router-dom";
import { ArrowRight, BriefcaseBusiness, Target } from 'lucide-react';

export default function RadarOpportunitiesPage() {
  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#FDFBF7_0%,#F9F5EC_100%)] px-6 py-8 text-[#0B1B2B]">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <section className="rounded-[32px] border border-[#E8E0D0] bg-white/90 p-7 shadow-[0_24px_60px_-36px_rgba(11,27,43,0.35)] backdrop-blur-sm">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#F7F3E8] px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-[#9A7A1C]">
                <BriefcaseBusiness size={14} />
                Opportunity Pipeline
              </div>
              <h1 className="mt-4 text-3xl font-semibold tracking-tight">商机池</h1>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                这里集中查看已识别的商业机会，方便你判断哪些机会值得继续推进，哪些还需要先回到候选池或外联库补齐上下文。
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link
                to="/customer/radar"
                className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-white px-4 py-2 text-sm font-semibold text-slate-700"
              >
                返回工作台
              </Link>
              <Link
                to="/customer/radar/prospects"
                className="inline-flex items-center gap-2 rounded-full bg-[#0B1B2B] px-4 py-2 text-sm font-semibold text-white"
              >
                打开外联库
                <ArrowRight size={14} />
              </Link>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <div className="rounded-3xl border border-[#E8E0D0] bg-[#FFFCF7] p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9A7A1C]">总商机数</p>
              <p className="mt-3 text-3xl font-bold">0</p>
              <p className="mt-2 text-xs text-slate-500">当前空数据基线下暂无商机记录</p>
            </div>
            <div className="rounded-3xl border border-[#E8E0D0] bg-[#FFFCF7] p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9A7A1C]">推进中</p>
              <p className="mt-3 text-3xl font-bold">0</p>
              <p className="mt-2 text-xs text-slate-500">后续识别出的机会会在这里进入推进阶段</p>
            </div>
            <div className="rounded-3xl border border-[#E8E0D0] bg-[#FFFCF7] p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9A7A1C]">已成交</p>
              <p className="mt-3 text-3xl font-bold">0</p>
              <p className="mt-2 text-xs text-slate-500">成交后可在后续版本扩展为历史机会归档</p>
            </div>
          </div>
        </section>

        <section className="rounded-[32px] border border-dashed border-[#D8CBAF] bg-white/85 px-8 py-12 text-center shadow-[0_24px_60px_-42px_rgba(11,27,43,0.35)]">
          <div className="mx-auto flex max-w-xl flex-col items-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-[#F7F3E8] text-[#9A7A1C]">
              <Target size={28} />
            </div>
            <h2 className="mt-5 text-2xl font-semibold">还没有商业机会</h2>
            <p className="mt-3 text-sm leading-6 text-slate-500">
              当前空数据是正常状态。你可以先从候选池导入线索，或在外联库完成联系人补全与背调，系统后续识别出的公开商机会在这里集中展示。
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to="/customer/radar/candidates"
                className="inline-flex items-center gap-2 rounded-full bg-[#0B1B2B] px-5 py-2.5 text-sm font-semibold text-white"
              >
                前往候选池
                <ArrowRight size={14} />
              </Link>
              <Link
                to="/customer/radar/prospects"
                className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-white px-5 py-2.5 text-sm font-semibold text-slate-700"
              >
                打开外联库
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}