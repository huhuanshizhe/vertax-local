"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { CalendarIcon, ChevronUp, ChevronDown } from "lucide-react";
import { zhCN } from "date-fns/locale";
import { DismissableLayer } from "radix-ui/internal";
import { cn } from "@/lib/utils";
import ReactDatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import "./datetime-picker.css";

/**
 * 弹层挂到 body，并注册为 DismissableLayer.Branch：
 * 1. Modal Dialog 会把 body 设为 pointer-events:none，Branch 需 pointer-events:auto 才能点选
 * 2. Branch 内的点击不算 Dialog outside，避免被 preventDefault 吞掉
 */
function PopperPortal({ children }: { children: React.ReactNode }) {
  return createPortal(
    <DismissableLayer.Branch
      data-datetime-picker-portal=""
      style={{ pointerEvents: "auto" }}
    >
      {children}
    </DismissableLayer.Branch>,
    document.body,
  );
}

export type DateTimePickerMode = "date" | "time" | "datetime";
export type DateTimePickerValueFormat = "iso" | "date";

interface DateTimePickerProps {
  /** 当前值（ISO 字符串或 YYYY-MM-DD） */
  value?: string | null;
  /** 值变化回调 */
  onChange?: (value: string) => void;
  /** 显示模式 */
  mode?: DateTimePickerMode;
  /** 输出格式："iso" 返回带+08:00的ISO字符串（默认），"date" 返回 YYYY-MM-DD */
  valueFormat?: DateTimePickerValueFormat;
  /** 占位符 */
  placeholder?: string;
  /** 自定义类名 */
  className?: string;
  /** 时间间隔（分钟），默认 15 */
  timeInterval?: number;
  /** 最小时间（仅 time/datetime 模式） */
  minTime?: Date;
  /** 最大时间（仅 time/datetime 模式） */
  maxTime?: Date;
  /** 可选的最早日期 */
  minDate?: Date;
  /** 可选的最晚日期 */
  maxDate?: Date;
  /** 是否禁用 */
  disabled?: boolean;
  /** 校验失败样式 */
  invalid?: boolean;
  /** 失焦 / 日历关闭时回调（用于表单字段校验） */
  onBlur?: () => void;
}

/* ========== TimeSegments：时分秒三段选择器 ========== */

interface TimeSegmentsProps {
  hour: number;
  minute: number;
  second: number;
  onChange: (h: number, m: number, s: number) => void;
}

/** 生成 0~max 的数字选项（补零到两位） */
function timeOptions(max: number) {
  const opts: { value: number; label: string }[] = [];
  for (let i = 0; i <= max; i++) {
    opts.push({ value: i, label: String(i).padStart(2, "0") });
  }
  return opts;
}

const HOUR_OPTIONS = timeOptions(23);
const MINUTE_OPTIONS = timeOptions(59);
const SECOND_OPTIONS = timeOptions(59);

function TimeSegment({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  options: { value: number; label: string }[];
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const increment = () => {
    const last = options[options.length - 1].value;
    onChange(value >= last ? options[0].value : value + 1);
  };
  const decrement = () => {
    const first = options[0].value;
    onChange(value <= first ? options[options.length - 1].value : value - 1);
  };

  return (
    <div className="time-segment">
      <button
        type="button"
        className="time-segment-btn"
        onClick={increment}
        disabled={disabled}
        tabIndex={-1}
        aria-label={`${label}增加`}
      >
        <ChevronUp className="h-3 w-3" />
      </button>
      <select
        className="time-segment-select"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={disabled}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="time-segment-btn"
        onClick={decrement}
        disabled={disabled}
        tabIndex={-1}
        aria-label={`${label}减少`}
      >
        <ChevronDown className="h-3 w-3" />
      </button>
    </div>
  );
}

function TimeSegments({ hour, minute, second, onChange, disabled }: TimeSegmentsProps & { disabled?: boolean }) {
  return (
    <div className="time-segments-wrapper">
      <div className="time-segments-row">
        <TimeSegment label="时" value={hour} options={HOUR_OPTIONS} onChange={(h) => onChange(h, minute, second)} disabled={disabled} />
        <span className="time-segments-sep">:</span>
        <TimeSegment label="分" value={minute} options={MINUTE_OPTIONS} onChange={(m) => onChange(hour, m, second)} disabled={disabled} />
        <span className="time-segments-sep">:</span>
        <TimeSegment label="秒" value={second} options={SECOND_OPTIONS} onChange={(s) => onChange(hour, minute, s)} disabled={disabled} />
      </div>
    </div>
  );
}

/* ========== 工具函数 ========== */

/** 将 Date 转为带 +08:00 偏移的 ISO 字符串 */
function toShanghaiIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}+08:00`;
}

/** 将 Date 转为 YYYY-MM-DD 格式 */
function toDateStr(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 将值转为 Date 对象（兼容 ISO 和 YYYY-MM-DD 格式） */
function parseValue(value: string | null | undefined): Date | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

/** 根据模式获取显示文本 */
function formatDisplay(value: string | undefined | null, mode: DateTimePickerMode): string {
  if (!value) return "";
  const d = parseValue(value);
  if (!d || isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const h = pad(d.getHours());
  const min = pad(d.getMinutes());
  const s = pad(d.getSeconds());
  if (mode === "date") return `${y}年${m}月${day}日`;
  if (mode === "time") return `${h}:${min}:${s}`;
  return `${y}年${m}月${day}日 ${h}:${min}:${s}`;
}

/** 根据模式获取 react-datepicker 的 dateFormat */
function getDateFormat(mode: DateTimePickerMode): string {
  if (mode === "date") return "yyyy年M月d日";
  if (mode === "time") return "HH:mm:ss";
  return "yyyy年M月d日 HH:mm:ss";
}

/** 根据模式获取默认占位符 */
function getDefaultPlaceholder(mode: DateTimePickerMode): string {
  if (mode === "date") return "选择日期";
  if (mode === "time") return "选择时间";
  return "选择日期时间";
}

type PickerTriggerProps = {
  value?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  onBlur?: React.FocusEventHandler<HTMLButtonElement>;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  displayText?: string;
  invalid?: boolean;
};

/** react-datepicker customInput 必须 forwardRef，否则弹层定位/回写异常 */
const PickerTrigger = React.forwardRef<HTMLButtonElement, PickerTriggerProps>(
  function PickerTrigger(
    {
      value: _injectedValue,
      onClick,
      onBlur,
      className,
      disabled,
      placeholder,
      displayText,
      invalid,
      ...rest
    },
    ref,
  ) {
    const text = displayText || placeholder || "";
    return (
      <button
        {...rest}
        ref={ref}
        type="button"
        onClick={onClick}
        onBlur={onBlur}
        aria-invalid={invalid || undefined}
        className={cn("datetime-picker-input", invalid && "datetime-picker-input--invalid", className)}
        disabled={disabled}
      >
        <CalendarIcon className={cn("h-4 w-4 shrink-0", invalid ? "text-red-400" : "text-slate-400")} />
        <span className={cn(!displayText && (invalid ? "text-red-400" : "text-slate-400"))}>{text}</span>
      </button>
    );
  },
);

export function DateTimePicker({
  value,
  onChange,
  mode = "datetime",
  valueFormat = "iso",
  placeholder,
  className,
  disabled,
  minDate,
  maxDate,
  invalid,
  onBlur,
}: DateTimePickerProps) {
  const defaultPlaceholder = getDefaultPlaceholder(mode);
  const selectedDate = parseValue(value ?? null);
  const blurTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const emitBlur = React.useCallback(() => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
    }
    // 等日历关闭/焦点落定后再校验，避免点选日期时误触发
    blurTimerRef.current = setTimeout(() => {
      onBlur?.();
    }, 0);
  }, [onBlur]);

  React.useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  // 当前时分秒
  const now = selectedDate ?? new Date();
  const [hour, setHour] = React.useState(now.getHours());
  const [minute, setMinute] = React.useState(now.getMinutes());
  const [second, setSecond] = React.useState(now.getSeconds());

  // 时间变化时合并日期，回调给外部
  const handleTimeChange = React.useCallback(
    (h: number, m: number, s: number) => {
      setHour(h);
      setMinute(m);
      setSecond(s);
      const base = selectedDate ?? new Date();
      const merged = new Date(base);
      merged.setHours(h, m, s);
      onChange?.(valueFormat === "date" ? toDateStr(merged) : toShanghaiIso(merged));
    },
    [selectedDate, onChange, valueFormat],
  );

  // 日期变化时保留当前时分秒（勿原地 mutate react-datepicker 传入的 Date）
  const handleDateChange = React.useCallback(
    (date: Date | null) => {
      if (!date) return;
      const merged = new Date(date);
      merged.setHours(hour, minute, second);
      onChange?.(valueFormat === "date" ? toDateStr(merged) : toShanghaiIso(merged));
    },
    [hour, minute, second, onChange, valueFormat],
  );

  // value 外部变化时同步时分秒
  React.useEffect(() => {
    if (selectedDate) {
      setHour(selectedDate.getHours());
      setMinute(selectedDate.getMinutes());
      setSecond(selectedDate.getSeconds());
    }
  }, [value]);

  const showTime = mode === "time" || mode === "datetime";
  const displayText = value ? formatDisplay(value, mode) : "";

  return (
    <div className={cn("datetime-picker-wrapper", className)}>
      <ReactDatePicker
        selected={selectedDate}
        onChange={handleDateChange}
        onBlur={emitBlur}
        onCalendarClose={emitBlur}
        dateFormat={getDateFormat(mode)}
        placeholderText={placeholder ?? defaultPlaceholder}
        disabled={disabled}
        minDate={minDate}
        maxDate={maxDate}
        showTimeSelect={showTime}
        showTimeSelectOnly={mode === "time"}
        timeFormat="HH:mm:ss"
        timeIntervals={15}
        locale={zhCN}
        calendarClassName="react-datepicker-custom-calendar"
        popperClassName="react-datepicker-custom-popper"
        popperContainer={PopperPortal}
        {...(showTime && {
          children: (
            <TimeSegments
              hour={hour}
              minute={minute}
              second={second}
              onChange={handleTimeChange}
              disabled={disabled}
            />
          ),
        })}
        customInput={
          <PickerTrigger
            disabled={disabled}
            placeholder={placeholder ?? defaultPlaceholder}
            displayText={displayText}
            invalid={invalid}
          />
        }
      />
    </div>
  );
}
