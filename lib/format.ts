import {
  formatDateKeyInTimeZone,
  formatMonthKeyInTimeZone,
  getAppTimeZone,
} from "@/lib/timezone";

export function formatBRL(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value || 0);
}

export function formatDate(date: Date | string, timeZone = getAppTimeZone()) {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: getAppTimeZone(timeZone),
  }).format(d);
}

export function formatDateTime(
  date: Date | string,
  timeZone = getAppTimeZone()
) {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: getAppTimeZone(timeZone),
  }).format(d);
}

export function formatTime(date: Date | string, timeZone = getAppTimeZone()) {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: getAppTimeZone(timeZone),
  }).format(d);
}

export function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export function addDays(d: Date, days: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}

export const WEEKDAYS = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

export const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export function monthKey(d: Date | string, timeZone = getAppTimeZone()) {
  return formatMonthKeyInTimeZone(d, timeZone);
}

export function todayKey(timeZone = getAppTimeZone()) {
  return formatDateKeyInTimeZone(new Date(), timeZone);
}

export function parseLocalDate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}