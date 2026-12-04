import React, { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import {
  api, Appointment, ApptMode, Case, CaseDetail, CaseStatus, CATEGORIES, Category, categoryLabel, ContactOutcome,
  Course, courseTitle, LookupStudent, Priority, qs,
} from '../api';
import { useAuth } from '../auth';
import { ContactButtons, DateTimeField } from '../components';
import {
  Badge, Button, Card, Choice, Empty, ErrorText, Field, Loading, Row, Screen, SectionTitle, colors, formatDate,
  formatDateTime, humanize, notify, styles, useLoad,
} from '../ui';

const STATUS_FILTERS: { value: CaseStatus | 'active'; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'open', label: 'Not scheduled' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'resolved', label: 'Resolved' },
];

/** What a course teacher sees for a concern they raised. */
const RAISED_STATUS: Record<CaseStatus, string> = {
  open: 'Waiting for advisor',
  scheduled: 'Counselling booked',
  resolved: 'Counselled',
};

/** Concern list; as a pushed screen (CaseList) it takes program_id / advisor_id filters from a status report. */
export function CasesScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const scoped = route?.params?.program_id || route?.params?.advisor_id;
  const [view, setView] = useState<'advisees' | 'raised'>('advisees');
  const [filter, setFilter] = useState<CaseStatus | 'active'>('active');
  const raised = view === 'raised';
  const list = useLoad(
    () => api.get<Case[]>(`/cases${qs({
      raised: raised ? 1 : undefined,
      program_id: route?.params?.program_id,
      advisor_id: route?.params?.advisor_id,
      ...(filter === 'active' ? { active: 1 } : { status: filter }),
    })}`),
    [filter, raised, route?.params?.program_id, route?.params?.advisor_id],
  );
  return (
    <View style={styles.screen}>
      <View style={{ padding: 12, paddingBottom: 0 }}>
        {user?.role === 'faculty' && !scoped ? (
          <View style={[styles.rowBetween, { marginBottom: 10 }]}>
            <View style={{ flex: 1, marginBottom: -14 }}>
              <Choice options={[{ value: 'advisees', label: 'My advisees' }, { value: 'raised', label: 'I raised' }]}
                value={view} onChange={setView} />
            </View>
            <Button title="+ Raise" small onPress={() => navigation.navigate('RaiseCase', {})} />
          </View>
        ) : null}
        <Choice options={STATUS_FILTERS} value={filter} onChange={setFilter} />
      </View>
      <ErrorText text={list.error} />
      <FlatList
        data={list.data || []}
        keyExtractor={(k) => String(k.id)}
        contentContainerStyle={{ padding: 12, paddingTop: 0 }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <Empty text={raised
            ? 'You have not raised any concerns. Tap "+ Raise" when a student in your course is struggling.'
            : filter === 'active' ? 'None of your advisees need counselling right now.' : 'Nothing here.'} />
        )}
        renderItem={({ item: k }) => (
          <Card onPress={() => navigation.navigate('CaseDetail', { id: k.id })}>
            <View style={styles.rowBetween}>
              <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{k.student_name}</Text>
              <Badge value={k.category === 'failed' || k.priority === 'high' ? 'high' : 'normal'} label={categoryLabel(k.category)} />
              <Badge value={k.status} label={k.limited ? RAISED_STATUS[k.status] : k.status === 'open' ? 'To call' : undefined} />
            </View>
            <Text style={styles.sub} numberOfLines={1}>
              {k.student_no} - {k.program_code}{k.course ? ` - ${k.course}` : ''}{k.marks ? ` (${k.marks})` : ''}
            </Text>
            {k.reason && k.reason !== categoryLabel(k.category)
              ? <Text style={[styles.sub, { color: colors.text }]} numberOfLines={2}>{k.reason}</Text> : null}
            {k.next_appointment ? (
              <Text style={{ color: colors.warn, marginTop: 4, fontWeight: '600' }}>Appointment {formatDateTime(k.next_appointment)}</Text>
            ) : null}
            <Text style={styles.hint}>
              {raised
                ? `Advisor: ${k.faculty_name || 'not assigned'}`
                : `Raised by ${k.raised_by === user?.id ? 'you' : k.raised_by_name || 'unknown'}${user?.role !== 'faculty' && k.faculty_name ? ` - Advisor: ${k.faculty_name}` : ''}`}
            </Text>
          </Card>
        )}
      />
    </View>
  );
}

const OUTCOMES: { value: ContactOutcome; label: string }[] = [
  { value: 'reached', label: 'Reached' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'left_message', label: 'Left message' },
  { value: 'wrong_number', label: 'Wrong number' },
];

export function CaseDetailScreen({ route, navigation }: any) {
  const { id } = route.params;
  const k = useLoad(() => api.get<CaseDetail>(`/cases/${id}`), [id]);
  const [outcome, setOutcome] = useState<ContactOutcome | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const c = k.data;
  if (!c) return k.error ? <Screen><ErrorText text={k.error} /></Screen> : <Loading />;

  const logCall = async () => {
    if (!outcome) return;
    setBusy(true);
    try {
      await api.post(`/cases/${c.id}/contacts`, { outcome, note });
      setOutcome(null);
      setNote('');
      k.reload();
    } catch (e: any) { notify('Could not save', e.message); } finally { setBusy(false); }
  };
  const setStatus = async (status: CaseStatus) => {
    try {
      await api.put(`/cases/${c.id}`, { status });
      k.reload();
    } catch (e: any) { notify('Could not update', e.message); }
  };

  const summary = (
    <Card>
      <View style={styles.rowBetween}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, flex: 1 }}>{c.student_name}</Text>
        <Badge value={c.status} label={c.limited ? RAISED_STATUS[c.status] : undefined} />
      </View>
      <Text style={styles.sub}>{c.student_no} - {c.program_code}</Text>
      <View style={{ marginTop: 10 }}>
        <Row label="Reason" value={categoryLabel(c.category)} />
        <Row label="Course" value={c.course} />
        <Row label="Marks" value={c.marks} />
        <Row label="Details" value={c.reason !== categoryLabel(c.category) ? c.reason : null} />
        <Row label="Priority" value={humanize(c.priority)} />
        <Row label="Raised" value={`${formatDate(c.created_at)}${c.raised_by_name ? ` by ${c.raised_by_name}` : ''}`} />
        <Row label="Advisor" value={c.faculty_name || 'Not assigned'} />
        {c.next_appointment ? <Row label="Counselling" value={formatDateTime(c.next_appointment)} /> : null}
      </View>
      {!c.limited ? <ContactButtons phone={c.student_phone} email={c.student_email} /> : null}
    </Card>
  );

  // Course teacher who raised it: status only; the advisor handles the student.
  if (c.limited) {
    return (
      <Screen>
        {summary}
        <Text style={[styles.hint, { textAlign: 'center', marginTop: 8 }]}>
          {c.faculty_name ? `${c.faculty_name} (the student's advisor)` : "The student's advisor"} will contact the student and
          arrange counselling. The status here updates as they do.
        </Text>
      </Screen>
    );
  }

  const appointments = c.appointments || [];
  const contacts = c.contacts || [];
  return (
    <Screen>
      {summary}

      {c.status !== 'resolved' ? (
        <Button title="Schedule counselling appointment" onPress={() => navigation.navigate('ScheduleAppointment', { caseId: c.id, studentName: c.student_name })} />
      ) : null}

      <SectionTitle>Appointments</SectionTitle>
      {appointments.length === 0 ? <Empty text="No appointment yet." /> : null}
      {appointments.map((a: Appointment) => (
        <Card key={a.id} onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}>
          <View style={styles.rowBetween}>
            <Text style={[styles.title, { fontSize: 15 }]}>{formatDateTime(a.scheduled_at)}</Text>
            <Badge value={a.status} />
          </View>
          <Text style={styles.sub}>{humanize(a.mode)}{a.location ? ` - ${a.location}` : ''}</Text>
          {a.outcome ? <Text style={[styles.sub, { color: colors.text }]} numberOfLines={2}>{a.outcome}</Text> : null}
        </Card>
      ))}

      <SectionTitle>Call log</SectionTitle>
      <Card>
        <Choice label="Record a call to the student" options={OUTCOMES} value={outcome} onChange={setOutcome} />
        {outcome ? (
          <>
            <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. will come on Sunday" />
            <Button title="Save call" small onPress={logCall} loading={busy} />
          </>
        ) : null}
      </Card>
      {contacts.map((ct) => (
        <View key={ct.id} style={{ paddingVertical: 6, paddingHorizontal: 4 }}>
          <Text style={{ color: colors.text, fontWeight: '600' }}>
            {humanize(ct.outcome)} <Text style={styles.hint}>- {formatDateTime(ct.created_at)}{ct.user_name ? `, ${ct.user_name}` : ''}</Text>
          </Text>
          {ct.note ? <Text style={styles.sub}>{ct.note}</Text> : null}
        </View>
      ))}

      <SectionTitle>Case</SectionTitle>
      {c.status !== 'resolved'
        ? <Button title="Mark resolved" variant="secondary" onPress={() => setStatus('resolved')} />
        : <Button title="Reopen" variant="secondary" onPress={() => setStatus('open')} />}
    </Screen>
  );
}

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' },
];

/** Find any student in the university by ID or name. */
function StudentSearch({ onPick }: { onPick: (s: LookupStudent) => void }) {
  const [q, setQ] = useState('');
  const results = useLoad(() => api.get<LookupStudent[]>(`/students/lookup${qs({ q })}`), [q]);
  return (
    <View>
      <Text style={styles.label}>Student *</Text>
      <TextInput value={q} onChangeText={setQ} placeholder="Type student ID or name" placeholderTextColor="#9AA4AF"
        style={styles.input} autoCapitalize="none" autoFocus />
      <Text style={styles.hint}>Any student in the university, e.g. from your course class list.</Text>
      <View style={{ marginTop: 8 }}>
        {q.trim().length >= 2 && results.data?.length === 0 && !results.loading ? <Empty text="No student found." /> : null}
        {(results.data || []).map((s) => (
          <Pressable key={s.id} onPress={() => onPick(s)} style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
            <Text style={styles.title}>{s.name}</Text>
            <Text style={styles.sub}>{s.student_no} - {s.program_code} - {s.college_name}</Text>
            <Text style={styles.hint}>Advisor: {s.faculty_name || 'not assigned'}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function RaiseCaseScreen({ route, navigation }: any) {
  const params = route.params || {};
  const bulkIds: number[] | undefined = params.studentIds;
  const [student, setStudent] = useState<{ id: number; name: string; student_no?: string; advisor?: string | null } | null>(
    params.studentId ? { id: params.studentId, name: params.studentName, advisor: params.advisor } : null,
  );
  const [category, setCategory] = useState<Category | null>(null);
  const [course, setCourse] = useState('');
  const [marks, setMarks] = useState('');
  const [reason, setReason] = useState('');
  const [priority, setPriority] = useState<Priority | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const myCourses = useLoad(() => api.get<Course[]>('/courses'));

  if (!student && !bulkIds) {
    return (
      <Screen>
        {myCourses.data?.length ? (
          <>
            <SectionTitle>From my courses</SectionTitle>
            {myCourses.data.map((c) => (
              <Card key={c.id} onPress={() => navigation.replace('CourseDetail', { id: c.id, title: `${c.code}${c.section ? ` (${c.section})` : ''}` })}>
                <Text style={styles.title}>{courseTitle(c)}</Text>
                <Text style={styles.hint}>{c.student_count} students - pick one or several</Text>
              </Card>
            ))}
            <SectionTitle>Or find any student</SectionTitle>
          </>
        ) : null}
        <StudentSearch onPick={(s) => setStudent({ id: s.id, name: s.name, student_no: s.student_no, advisor: s.faculty_name })} />
      </Screen>
    );
  }

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const common = { category, marks, reason, priority: priority || undefined };
      if (bulkIds) {
        const r = await api.post<{ created: number; skipped: { student_id: number; message: string }[] }>('/cases/bulk',
          { ...common, course_id: params.courseId, student_ids: bulkIds });
        notify(`${r.created} concern${r.created === 1 ? '' : 's'} sent to advisors`,
          r.skipped.length ? `${r.skipped.length} skipped (already have an open concern for this course).` : undefined);
        navigation.goBack();
      } else {
        const k = await api.post<Case>('/cases', { ...common, student_id: student!.id, course_id: params.courseId, course });
        navigation.replace('CaseDetail', { id: k.id });
      }
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const needsDetails = category === 'other' && !reason.trim();
  return (
    <Screen>
      <Card style={styles.rowBetween as any}>
        <View style={{ flex: 1 }}>
          {bulkIds ? (
            <>
              <Text style={styles.title}>{bulkIds.length} students</Text>
              <Text style={styles.sub} numberOfLines={3}>{(params.studentNames || []).join(', ')}</Text>
              <Text style={styles.hint}>Each concern goes to that student's own advisor.</Text>
            </>
          ) : (
            <>
              <Text style={styles.title}>{student!.name}</Text>
              {student!.student_no ? <Text style={styles.sub}>{student!.student_no}</Text> : null}
              <Text style={styles.hint}>Advisor: {student!.advisor || 'not assigned yet'}</Text>
            </>
          )}
        </View>
        {!params.studentId && !bulkIds ? <Button title="Change" small variant="ghost" onPress={() => setStudent(null)} /> : null}
      </Card>
      <ErrorText text={error} />
      <Choice label="Reason *" options={CATEGORIES} value={category} onChange={setCategory} />
      {params.courseLabel
        ? <Row label="Course" value={params.courseLabel} />
        : <Field label="Course" value={course} onChangeText={setCourse} placeholder="e.g. MATH 101 Calculus" />}
      <View style={{ height: params.courseLabel ? 12 : 0 }} />
      <Field label={bulkIds ? 'Marks (same for all, optional)' : 'Marks'} value={marks} onChangeText={setMarks} placeholder="e.g. 8/30 in midterm" />
      <Field label={category === 'other' ? 'Describe the problem *' : 'Details (optional)'} value={reason} onChangeText={setReason}
        multiline placeholder="e.g. Absent from 5 lectures, did not submit lab 3" />
      <Choice label="Priority" options={PRIORITIES} value={priority ?? (category === 'failed' ? 'high' : 'normal')} onChange={setPriority} />
      <Button title={bulkIds ? `Send ${bulkIds.length} concerns to advisors` : 'Send to advisor'} onPress={save} loading={busy}
        disabled={!category || needsDetails} />
      <Text style={[styles.hint, { textAlign: 'center' }]}>The student's advisor will contact them and arrange counselling.</Text>
    </Screen>
  );
}

const MODES: { value: ApptMode; label: string }[] = [
  { value: 'in_person', label: 'In person' }, { value: 'phone', label: 'Phone' }, { value: 'online', label: 'Online' },
];

function nextSlot() {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  d.setHours(10, 0, 0, 0);
  return d;
}

export function ScheduleAppointmentScreen({ route, navigation }: any) {
  const { caseId, studentName, appointment } = route.params as { caseId: number; studentName: string; appointment?: Appointment };
  const editing = !!appointment;
  const [when, setWhen] = useState<Date>(appointment ? new Date(appointment.scheduled_at) : nextSlot());
  const [mode, setMode] = useState<ApptMode>(appointment?.mode || 'in_person');
  const [location, setLocation] = useState(appointment?.location || '');
  const [notes, setNotes] = useState(appointment?.notes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { case_id: caseId, scheduled_at: when.toISOString(), mode, location, notes };
      const a = editing
        ? await api.put<Appointment>(`/appointments/${appointment!.id}`, body)
        : await api.post<Appointment>('/appointments', body);
      navigation.replace('AppointmentDetail', { id: a.id });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Text style={[styles.title, { marginBottom: 14 }]}>{editing ? 'Reschedule' : 'Appointment'} with {studentName}</Text>
      <ErrorText text={error} />
      <DateTimeField label="Date and time" value={when} onChange={setWhen} />
      <Choice label="Meeting type" options={MODES} value={mode} onChange={setMode} />
      <Field label={mode === 'online' ? 'Meeting link' : 'Location'} value={location} onChangeText={setLocation}
        placeholder={mode === 'online' ? 'https://...' : mode === 'phone' ? 'Optional' : 'e.g. Office 2-115'} autoCapitalize="none" />
      <Field label="Notes for the session" value={notes} onChangeText={setNotes} multiline />
      <Button title={editing ? 'Save new time' : 'Book appointment'} onPress={save} loading={busy} />
      <Text style={[styles.hint, { textAlign: 'center' }]}>Tip: call the student first to agree on a time.</Text>
    </Screen>
  );
}
