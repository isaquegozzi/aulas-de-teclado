"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatTime, WEEKDAYS } from "@/lib/format";
import {
  addCalendarDaysToKey,
  formatDateKeyInTimeZone,
  formatDateKeyPtBr,
  getWeekdayFromDateKey,
  getWeekStartDateKey,
  groupLessonsByDateKey,
} from "@/lib/timezone";
import LessonModal from "@/components/lesson-modal";

type Student = { id: string; name: string; color: string | null; lessonValue: number };
type Lesson = {
  id: string;
  studentId: string;
  date: string;
  durationMin: number;
  topic: string | null;
  material: string | null;
  status: string;
  value: number;
  paid: boolean;
  isMakeUp: boolean;
  notes: string | null;
  student: Student;
};

const statusStyles: Record<string, { border: string; bg: string; text: string }> = {
  AGENDADA: { border: "#4f46e5", bg: "#eef2ff", text: "#4f46e5" },
  REPOSICAO: { border: "#7c3aed", bg: "#f5f3ff", text: "#7c3aed" },
  CONCLUIDA: { border: "#059669", bg: "#ecfdf5", text: "#059669" },
  CANCELADA: { border: "#d1d5db", bg: "#f9fafb", text: "#9ca3af" },
  FALTA: { border: "#dc2626", bg: "#fef2f2", text: "#dc2626" },
};

export default function AgendaClient() {
  const [weekStartKey, setWeekStartKey] = useState(() => getWeekStartDateKey());
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Lesson | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const dayKeys = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addCalendarDaysToKey(weekStartKey, i)),
    [weekStartKey]
  );

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      from: dayKeys[0],
      to: dayKeys[6],
    });
    const [lessonsRes, studentsRes] = await Promise.all([
      fetch(`/api/lessons?${params}`),
      fetch("/api/students"),
    ]);
    if (lessonsRes.ok) {
      setLessons(await lessonsRes.json());
    }
    if (studentsRes.ok) {
      setStudents(await studentsRes.json());
    }
  }, [dayKeys]);

  useEffect(() => {
    void load();
  }, [load]);

  const lessonsByDay = useMemo(() => groupLessonsByDateKey(lessons), [lessons]);

  const todayStr = useMemo(() => formatDateKeyInTimeZone(new Date()), []);

  async function handleDelete(id: string) {
    if (!confirm("Excluir esta aula?")) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/lessons/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setActionError(data.error || "Não foi possível excluir a aula.");
        return;
      }
      setModalOpen(false);
      setEditing(null);
      void load();
    } catch {
      setActionError("Erro de conexão ao excluir a aula.");
    }
  }

  async function handleStatusChange(id: string, status: string) {
    setActionError(null);
    try {
      const res = await fetch(`/api/lessons/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setActionError(data.error || "Não foi possível atualizar o status da aula.");
        return;
      }
      setModalOpen(false);
      setEditing(null);
      void load();
    } catch {
      setActionError("Erro de conexão ao atualizar o status da aula.");
    }
  }

  function openNew(dateKey: string) {
    setActionError(null);
    setEditing(null);
    setSelectedDate(dateKey);
    setModalOpen(true);
  }

  function openEdit(lesson: Lesson) {
    setActionError(null);
    setEditing(lesson);
    setSelectedDate(null);
    setModalOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Agenda</h1>
          <p className="mt-1 text-sm text-gray-500">
            {formatDateKeyPtBr(dayKeys[0], { day: "2-digit", month: "long" })} —{" "}
            {formatDateKeyPtBr(dayKeys[6], {
              day: "2-digit",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekStartKey((w) => addCalendarDaysToKey(w, -7))}
            className="stripe-btn-secondary"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setWeekStartKey(getWeekStartDateKey())}
            className="stripe-btn-secondary"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => setWeekStartKey((w) => addCalendarDaysToKey(w, 7))}
            className="stripe-btn-secondary"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => openNew(dayKeys[0])}
            className="stripe-btn-primary"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Nova aula
          </button>
        </div>
      </div>

      {actionError && (
        <p
          role="alert"
          className="rounded-lg px-4 py-2 text-sm text-red-600"
          style={{ backgroundColor: "#fef2f2" }}
        >
          {actionError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7">
        {dayKeys.map((key) => {
          const dayLessons = lessonsByDay.get(key) || [];
          const isToday = key === todayStr;
          const weekdayIndex = getWeekdayFromDateKey(key);
          const dayNumber = key.slice(8, 10);
          return (
            <div
              key={key}
              className={`card overflow-hidden ${
                isToday ? "ring-2 ring-[#635bff]" : ""
              }`}
            >
              <div className={`flex items-center justify-between border-b px-3 py-2.5 ${
                isToday ? "bg-[#635bff]" : "bg-gray-50"
              }`}>
                <p className={`text-xs font-medium ${
                  isToday ? "text-white" : "text-gray-500"
                }`}>
                  {WEEKDAYS[weekdayIndex]}
                </p>
                <p className={`text-sm font-semibold ${
                  isToday ? "text-white" : "text-gray-900"
                }`}>
                  {dayNumber}
                </p>
              </div>
              <div className="min-h-[120px] space-y-1.5 p-2">
                {dayLessons.length === 0 && (
                  <p className="py-4 text-center text-xs text-gray-300">—</p>
                )}
                {dayLessons.map((l) => {
                  const time = formatTime(l.date);
                  const s = statusStyles[l.status] || statusStyles.AGENDADA;
                  return (
                    <button
                      type="button"
                      key={l.id}
                      className="w-full cursor-pointer rounded-md border px-2 py-1.5 text-left transition-colors hover:shadow-sm"
                      style={{ borderColor: s.border, backgroundColor: s.bg }}
                      onClick={() => openEdit(l)}
                      title={l.material || l.topic || l.student.name}
                    >
                      <p className="flex items-center justify-between">
                        <span className="truncate text-xs font-medium" style={{ color: s.text }}>
                          {l.student.name}
                        </span>
                        <span className="ml-1 shrink-0 text-[10px]" style={{ color: s.text }}>
                          {time}
                        </span>
                      </p>
                      <p className="mt-0.5 truncate text-[10px] opacity-70" style={{ color: s.text }}>
                        {l.topic || (l.isMakeUp ? "Reposição" : "Aula")}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {modalOpen && (
        <LessonModal
          students={students}
          editing={editing}
          initialDate={selectedDate}
          actionError={actionError}
          onClose={() => {
            setActionError(null);
            setModalOpen(false);
            setEditing(null);
          }}
          onSaved={() => {
            setActionError(null);
            setModalOpen(false);
            setEditing(null);
            void load();
          }}
          onDelete={editing ? () => void handleDelete(editing.id) : undefined}
          onStatusChange={editing ? (s) => void handleStatusChange(editing.id, s) : undefined}
        />
      )}
    </div>
  );
}
