import React, { useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { api, Appointment, ApptMode, Case, CaseDetail, CaseStatus, ContactOutcome, Priority, qs } from '../api';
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

export function CasesScreen({ navigation }: any) {
  const { user } = useAuth();
  const [filter, setFilter] = useState<CaseStatus | 'active'>('active');
  const list = useLoad(
    () => api.get<Case[]>(`/cases${qs(filter === 'active' ? { active: 1 } : { status: filter })}`),
    [filter],
  );
  return (
    <View style={styles.screen}>
      <View style={{ padding: 12, paddingBottom: 0 }}>
        <Choice options={STATUS_FILTERS} value={filter} onChange={setFilter} />
      </View>
      <ErrorText text={list.error} />
      <FlatList
        data={list.data || []}
        keyExtractor={(k) => String(k.id)}
        contentContainerStyle={{ padding: 12, paddingTop: 0 }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <Empty text={filter === 'active' ? 'No students waiting for counselling. Raise a concern from a student profile.' : 'Nothing here.'} />
        )}
        renderItem={({ item: k }) => (
          <Card onPress={() => navigation.navigate('CaseDetail', { id: k.id })}>
            <View style={styles.rowBetween}>
              <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{k.student_name}</Text>
              {k.priority === 'high' ? <Badge value="high" label="High" /> : null}
              <Badge value={k.status} label={k.status === 'open' ? 'To call' : undefined} />
            </View>
            <Text style={styles.sub} numberOfLines={1}>
              {k.student_no} - {k.program_code}{k.course ? ` - ${k.course}` : ''}{k.marks ? ` (${k.marks})` : ''}
            </Text>
            <Text style={[styles.sub, { color: colors.text }]} numberOfLines={2}>{k.reason}</Text>
            {k.next_appointment ? (
              <Text style={{ color: colors.warn, marginTop: 4, fontWeight: '600' }}>Appointment {formatDateTime(k.next_appointment)}</Text>
            ) : null}
            {user?.role !== 'faculty' && k.faculty_name ? <Text style={styles.hint}>Faculty: {k.faculty_name}</Text> : null}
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

  return (
    <Screen>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, flex: 1 }}>{c.student_name}</Text>
          <Badge value={c.status} />
        </View>
        <Text style={styles.sub}>{c.student_no} - {c.program_code}</Text>
        <View style={{ marginTop: 10 }}>
          <Row label="Course" value={c.course} />
          <Row label="Marks" value={c.marks} />
          <Row label="Concern" value={c.reason} />
          <Row label="Priority" value={humanize(c.priority)} />
          <Row label="Raised" value={`${formatDate(c.created_at)}${c.raised_by_name ? ` by ${c.raised_by_name}` : ''}`} />
        </View>
        <ContactButtons phone={c.student_phone} email={c.student_email} />
      </Card>

      {c.status !== 'resolved' ? (
        <Button title="Schedule counselling appointment" onPress={() => navigation.navigate('ScheduleAppointment', { caseId: c.id, studentName: c.student_name })} />
      ) : null}

      <SectionTitle>Appointments</SectionTitle>
      {c.appointments.length === 0 ? <Empty text="No appointment yet." /> : null}
      {c.appointments.map((a: Appointment) => (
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
      {c.contacts.map((ct) => (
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

export function RaiseCaseScreen({ route, navigation }: any) {
  const { studentId, studentName } = route.params;
  const [course, setCourse] = useState('');
  const [marks, setMarks] = useState('');
  const [reason, setReason] = useState('');
  const [priority, setPriority] = useState<Priority>('normal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const k = await api.post<Case>('/cases', { student_id: studentId, course, marks, reason, priority });
      navigation.replace('CaseDetail', { id: k.id });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Text style={[styles.title, { marginBottom: 14 }]}>Concern about {studentName}</Text>
      <ErrorText text={error} />
      <Field label="Course" value={course} onChangeText={setCourse} placeholder="e.g. MATH 101 Calculus" />
      <Field label="Marks" value={marks} onChangeText={setMarks} placeholder="e.g. 8/30 in midterm" />
      <Field label="What is the problem? *" value={reason} onChangeText={setReason} multiline
        placeholder="e.g. Low marks in midterm, absent from several lectures" />
      <Choice label="Priority" options={PRIORITIES} value={priority} onChange={setPriority} />
      <Button title="Raise concern" onPress={save} loading={busy} disabled={!reason.trim()} />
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
