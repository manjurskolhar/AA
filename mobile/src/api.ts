import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * API address: EXPO_PUBLIC_API_URL if set. Otherwise, the web app served by the server itself uses its own
 * address, and during development the machine running the Expo dev server on port 4000 (so a phone using
 * Expo Go on the same Wi-Fi reaches the server without configuration).
 */
function resolveBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const devServer = ['8081', '19006'].includes(window.location.port);
    return devServer ? `http://${window.location.hostname}:4000` : window.location.origin;
  }
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host || 'localhost'}:4000`;
}

export const BASE_URL = resolveBaseUrl();
const TOKEN_KEY = 'counselling.token';

export const tokenStore = {
  get: () => (Platform.OS === 'web' ? AsyncStorage.getItem(TOKEN_KEY) : SecureStore.getItemAsync(TOKEN_KEY)),
  set: (t: string) => (Platform.OS === 'web' ? AsyncStorage.setItem(TOKEN_KEY, t) : SecureStore.setItemAsync(TOKEN_KEY, t)),
  clear: () => (Platform.OS === 'web' ? AsyncStorage.removeItem(TOKEN_KEY) : SecureStore.deleteItemAsync(TOKEN_KEY)),
};

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;
export const setToken = (t: string | null) => { token = t; };
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res: Response;
  // Without a time limit a blocked connection leaves the screen spinning with no message.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), isForm ? 120_000 : 20_000);
  try {
    res = await fetch(`${BASE_URL}/api${path}`, {
      method,
      signal: ctrl.signal,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body == null ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, `Cannot reach the server at ${BASE_URL}. Check it is running and that this device is on the same network.`);
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, form),
};

export const qs = (params: Record<string, string | number | undefined | null>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

// ---------- Types ----------
export type Role = 'admin' | 'chairman' | 'assistant' | 'faculty';
export interface User {
  id: number; name: string; email: string; phone?: string | null; role: Role;
  college_id?: number | null; program_id?: number | null; college_name?: string | null; program_name?: string | null;
  active: boolean; student_count?: number; must_change_password?: boolean;
}
export interface College { id: number; name: string; program_count: number }
export interface Program { id: number; college_id: number; name: string; code: string; aliases?: string | null; college_name: string; student_count: number }
export interface Student {
  id: number; student_no: string; name: string; email?: string | null; phone?: string | null; level?: string | null;
  program_id: number; program_name: string; program_code: string; college_id: number; college_name: string;
  faculty_id?: number | null; faculty_name?: string | null; open_cases: number;
  campus?: string | null; major?: string | null; department?: string | null;
  earned_hours?: string | null; gpa?: string | null; academic_status?: string | null;
}
export type CaseStatus = 'open' | 'scheduled' | 'resolved';
export type Category = 'low_marks' | 'failed' | 'absences' | 'missing_work' | 'behaviour' | 'other';
export const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'low_marks', label: 'Low marks' }, { value: 'failed', label: 'Failed' }, { value: 'absences', label: 'Absences' },
  { value: 'missing_work', label: 'Missing work' }, { value: 'behaviour', label: 'Behaviour' }, { value: 'other', label: 'Other' },
];
export const categoryLabel = (c?: string | null) => CATEGORIES.find((x) => x.value === c)?.label || 'Other';
/** Minimal student record from the university-wide lookup (no contact details). */
export interface LookupStudent {
  id: number; student_no: string; name: string; program_code: string; program_name: string; college_name: string;
  faculty_name?: string | null; faculty_id?: number | null;
}
export type Priority = 'low' | 'normal' | 'high';
export interface Case {
  id: number; student_id: number; student_name: string; student_no: string; student_phone?: string | null;
  student_email?: string | null; program_code: string; college_name?: string; course?: string | null; marks?: string | null; reason: string;
  category: Category; raised_by?: number | null; limited: boolean;
  priority: Priority; status: CaseStatus; raised_by_name?: string | null; faculty_name?: string | null; advisor_id?: number | null;
  next_appointment?: string | null; created_at: string;
}
export type ContactOutcome = 'reached' | 'no_answer' | 'left_message' | 'wrong_number';
export interface Contact { id: number; case_id: number; outcome: ContactOutcome; note?: string | null; user_name?: string; created_at: string }
export type ApptStatus = 'scheduled' | 'completed' | 'cancelled' | 'no_show';
export type ApptMode = 'in_person' | 'phone' | 'online';
export interface Appointment {
  id: number; case_id: number; student_id: number; student_name: string; student_no: string; student_phone?: string | null;
  program_code: string; faculty_name?: string | null; scheduled_at: string; mode: ApptMode; location?: string | null;
  notes?: string | null; status: ApptStatus; outcome?: string | null; case_reason: string; course?: string | null; marks?: string | null;
}
/** contacts/appointments are absent for the status-only view a course teacher gets. */
export interface CaseDetail extends Case { contacts?: Contact[]; appointments?: Appointment[] }
export interface StudentDetail extends Student { cases: Case[]; contacts: Contact[]; appointments: Appointment[] }
export interface UploadSummary {
  total: number; created: number; updated: number; skipped: number; dry_run: boolean;
  errors: { row: number; student_no: string; message: string }[];
  warnings?: string[];
  advisor?: { id: number; name: string; email: string };
  sheet_advisor?: { email: string | null; college: string | null; department: string | null; current_term: string | null; program: string | null } | null;
}
export interface Dashboard {
  stats: { password_requests?: number; registrations_pending?: number; courses: number; raised_active: number; students: number; open_cases: number; scheduled_cases: number; resolved_cases: number; upcoming_appointments: number; completed_this_month: number };
  breakdown: { id: number; label: string; students: number; active_cases: number }[];
}
export interface Course {
  id: number; teacher_id: number; code: string; name: string; section: string; teacher_name?: string;
  student_count: number; active_concerns: number;
}
export interface RosterStudent {
  id: number; student_no: string; name: string; program_code: string; college_name: string;
  faculty_id?: number | null; faculty_name?: string | null; active_concerns: number;
}
export interface RosterUploadSummary {
  total: number; enrolled: number; already: number; created: number; skipped: number; dry_run: boolean;
  errors: { row: number; student_no: string; message: string }[];
}
export const courseTitle = (c: Pick<Course, 'code' | 'name' | 'section'>) =>
  `${c.code}${c.section ? ` (${c.section})` : ''} ${c.name}`;
export interface AuditEntry {
  id: number; at: string; user_id?: number | null; user_name?: string | null; role?: string | null;
  action: string; entity?: string | null; entity_id?: string | null; detail?: string | null; ip?: string | null;
}
