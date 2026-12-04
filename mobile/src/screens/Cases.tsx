import React, { useLayoutEffect, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import {
  api, Appointment, ApptMode, Case, CaseDetail, CaseStatus, CATEGORIES, Category, categoryLabel, ContactOutcome,
  Course, courseTitle, LookupStudent, Priority, qs,
} from '../api';
import { useAuth } from '../auth';
import { ContactButtons, DateTimeField } from '../components';
import {
  Avatar, Badge, Button, Card, Choice, Empty, ErrorText, Field, HeaderIcon, Icon, IconName, ListItem, Loading, Notice, ProfileHeader, Row,
  Screen, SearchBar, SectionTitle, Segmented, Text, colors, formatDate, formatDateTime, humanize, notify, styles, useLoad, useColumns, useFrame, useBottomSpace
} from '../ui';

const STATUS_FILTERS: { value: CaseStatus | 'active'; label: string }[] = [
  { value: 'active', label: 'All active' },
  { value: 'open', label: 'To call' },
  { value: 'scheduled', label: 'Booked' },
  { value: 'resolved', label: 'Solved' },
];

/** What a course teacher sees for a concern they raised. */
const RAISED_STATUS: Record<CaseStatus, string> = {
  open: 'Waiting for advisor',
  scheduled: 'Counselling booked',
  resolved: 'Counselled',
};

/** Concern list; as a pushed screen (CaseList) it takes program_id / advisor_id filters from a status report. */
export function CasesScreen({ navigation, route }: any) {
  const frame = useFrame();
  const bottom = useBottomSpace();
  const { listKey, listProps, itemStyle } = useColumns();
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
  useLayoutEffect(() => {
    if (user?.role !== 'faculty' || scoped) return;
    navigation.setOptions({
      headerRight: () => <HeaderIcon icon="add-circle-outline" label="Raise a concern" onPress={() => navigation.navigate('RaiseCase', {})} />,
    });
  }, [navigation, user?.role, scoped]);

  return (
    <View style={styles.screen}>
      <View style={{ ...frame, paddingTop: 16, paddingBottom: 0 }}>
        {user?.role === 'faculty' && !scoped ? (
          <Segmented options={[{ value: 'advisees', label: 'My advisees' }, { value: 'raised', label: 'Raised by me' }]}
            value={view} onChange={setView} />
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: -4 }}>
          <Choice options={STATUS_FILTERS} value={filter} onChange={setFilter} />
        </ScrollView>
        <ErrorText text={list.error} />
      </View>
      <FlatList
        key={listKey}
        {...listProps}
        data={list.data || []}
        keyExtractor={(k) => String(k.id)}
        contentContainerStyle={{ ...frame, paddingBottom: 48 + bottom }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <Empty icon={raised ? 'paper-plane-outline' : 'checkmark-circle-outline'} text={raised
            ? 'You have not raised any concerns. Use the + button when a student in one of your courses is struggling.'
            : filter === 'active' ? 'No concerns need attention right now.' : 'No concerns in this list.'} />
        )}
        renderItem={({ item: k }) => (
          <View style={itemStyle}>
            <CaseCard k={k} raised={raised} meId={user?.id} showAdvisor={user?.role !== 'faculty'}
              onPress={() => navigation.navigate('CaseDetail', { id: k.id })} />
          </View>
        )}
      />
    </View>
  );
}

const CATEGORY_ICON: Record<string, IconName> = {
  low_marks: 'trending-down', failed: 'close-circle', absences: 'calendar-clear', missing_work: 'document-text',
  behaviour: 'chatbubbles', other: 'ellipsis-horizontal-circle',
};

function CaseCard({ k, raised, meId, showAdvisor, onPress }: { k: Case; raised: boolean; meId?: number; showAdvisor: boolean; onPress: () => void }) {
  const urgent = k.category === 'failed' || k.priority === 'high';
  return (
    <Card onPress={onPress}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Avatar name={k.student_name} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[styles.rowBetween, { alignItems: 'flex-start' }]}>
            <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{k.student_name}</Text>
            <Badge value={k.status} label={k.limited ? RAISED_STATUS[k.status] : undefined} />
          </View>
          <Text style={[styles.sub, { marginTop: 1 }]} numberOfLines={1}>{k.student_no}  ·  {k.program_code}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Icon name={CATEGORY_ICON[k.category] || 'flag'} size={15} color={urgent ? colors.danger : colors.primary} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: urgent ? colors.danger : colors.primary }}>{categoryLabel(k.category)}</Text>
            {k.course ? <Text style={[styles.sub, { marginTop: 0, flex: 1 }]} numberOfLines={1}>in {k.course}{k.marks ? ` (${k.marks})` : ''}</Text> : null}
          </View>
          {k.reason && k.reason !== categoryLabel(k.category)
            ? <Text style={[styles.sub, { color: colors.text }]} numberOfLines={2}>{k.reason}</Text> : null}
          {k.next_appointment ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
              <Icon name="calendar" size={14} color={colors.warn} />
              <Text style={{ color: colors.warn, fontWeight: '600', fontSize: 13.5 }}>{formatDateTime(k.next_appointment)}</Text>
            </View>
          ) : null}
          <Text style={styles.meta} numberOfLines={1}>
            {raised
              ? `Advisor: ${k.faculty_name || 'not assigned'}`
              : `Raised by ${k.raised_by === meId ? 'you' : k.raised_by_name || 'unknown'}${showAdvisor && k.faculty_name ? `  ·  Advisor: ${k.faculty_name}` : ''}`}
            {`  ·  ${formatDate(k.created_at)}`}
          </Text>
        </View>
      </View>
    </Card>
  );
}

const OUTCOME_ICON: Record<string, IconName> = { reached: 'checkmark-circle', no_answer: 'call', left_message: 'chatbox-ellipses', wrong_number: 'close-circle' };

const OUTCOMES: { value: ContactOutcome; label: string }[] = [
  { value: 'reached', label: 'Reached' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'left_message', label: 'Left message' },
  { value: 'wrong_number', label: 'Wrong number' },
];

export function CaseDetailScreen({ route, navigation }: any) {
  const { id } = route.params;
  const { user } = useAuth();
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
      <ProfileHeader name={c.student_name} lines={[`Student ID ${c.student_no}  ·  ${c.program_code}`]} />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Badge value={c.status} label={c.limited ? RAISED_STATUS[c.status] : undefined} />
        {c.priority === 'high' ? <Badge value="high" /> : null}
      </View>
      {!c.limited ? <ContactButtons phone={c.student_phone} email={c.student_email} /> : null}
      <View style={{ marginTop: 12 }}>
        <Row label="Reason" value={categoryLabel(c.category)} />
        <Row label="Course" value={c.course} />
        <Row label="Marks" value={c.marks} />
        <Row label="Details" value={c.reason !== categoryLabel(c.category) ? c.reason : null} />
        <Row label="Priority" value={humanize(c.priority)} />
        <Row label="Raised" value={`${formatDate(c.created_at)}${c.raised_by_name ? ` by ${c.raised_by_name}` : ''}`} />
        <Row label="Advisor" value={c.faculty_name || 'Not assigned'} />
        {c.next_appointment ? <Row label="Counselling" value={formatDateTime(c.next_appointment)} /> : null}
      </View>
    </Card>
  );

  // Course teacher who raised it: status only; the advisor handles the student.
  if (c.limited) {
    return (
      <Screen>
        <Notice tone="info" title="Handled by the student's advisor">
          {`${c.faculty_name || "The student's advisor"} will contact the student and arrange counselling. This status updates as they do.`}
        </Notice>
        {summary}
      </Screen>
    );
  }

  const appointments = c.appointments || [];
  const contacts = c.contacts || [];
  return (
    <Screen>
      {summary}

      {c.status !== 'resolved' && c.advisor_id === user?.id ? (
        <Button title="Book counselling appointment" icon="calendar-outline" onPress={() => navigation.navigate('ScheduleAppointment', { caseId: c.id, studentName: c.student_name })} />
      ) : c.status !== 'resolved' ? (
        <Notice tone="info" title="Booked by the student's advisor">
          {c.faculty_name ? `${c.faculty_name} books the counselling appointment.` : 'Assign an advisor to this student so they can book counselling.'}
        </Notice>
      ) : null}

      <SectionTitle>Appointments</SectionTitle>
      {appointments.length === 0 ? <Card><Empty icon="calendar-clear-outline" text="No appointment booked yet." /></Card> : null}
      {appointments.map((a: Appointment) => (
        <ListItem key={a.id} onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}
          left={<Icon name="calendar-outline" size={22} color={colors.primary} />}
          title={formatDateTime(a.scheduled_at)}
          subtitle={`${humanize(a.mode)}${a.location ? `  ·  ${a.location}` : ''}`}
          meta={a.outcome}
          right={<Badge value={a.status} />} />
      ))}

      <SectionTitle>Calls to the student</SectionTitle>
      <Card>
        <Choice label="Record a call" options={OUTCOMES} value={outcome} onChange={setOutcome} />
        {outcome ? (
          <>
            <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Will come to the office on Sunday" />
            <Button title="Save call" icon="checkmark" onPress={logCall} loading={busy} />
          </>
        ) : null}
        {contacts.length ? <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 12 }} /> : null}
        {contacts.map((ct, i) => (
          <View key={ct.id} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8 }}>
            <View style={{ alignItems: 'center' }}>
              <Icon name={OUTCOME_ICON[ct.outcome] || 'call'} size={18} color={ct.outcome === 'reached' ? colors.ok : colors.muted} />
              {i < contacts.length - 1 ? <View style={{ width: 1, flex: 1, backgroundColor: colors.border, marginTop: 4 }} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600', fontSize: 14 }}>{humanize(ct.outcome)}</Text>
              <Text style={styles.meta}>{formatDateTime(ct.created_at)}{ct.user_name ? `  ·  ${ct.user_name}` : ''}</Text>
              {ct.note ? <Text style={[styles.sub, { color: colors.text }]}>{ct.note}</Text> : null}
            </View>
          </View>
        ))}
      </Card>

      <View style={{ marginTop: 16 }}>
        {c.status !== 'resolved'
          ? <Button title="Mark as solved" icon="checkmark-done" variant="secondary" onPress={() => setStatus('resolved')} />
          : <Button title="Reopen concern" icon="refresh" variant="secondary" onPress={() => setStatus('open')} />}
      </View>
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
      <SearchBar value={q} onChangeText={setQ} placeholder="Student ID or name" autoFocus style={{ marginBottom: 4 }} />
      <Text style={[styles.hint, { marginBottom: 12 }]}>Search any student in the university.</Text>
      {q.trim().length >= 2 && results.data?.length === 0 && !results.loading ? <Empty icon="search-outline" text="No student found." /> : null}
      {(results.data || []).map((s) => (
        <ListItem key={s.id} onPress={() => onPick(s)} left={<Avatar name={s.name} />} title={s.name}
          subtitle={`${s.student_no}  ·  ${s.program_code}  ·  ${s.college_name}`} meta={`Advisor: ${s.faculty_name || 'not assigned'}`} />
      ))}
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
            <SectionTitle>From one of my courses</SectionTitle>
            {myCourses.data.map((c) => (
              <ListItem key={c.id} onPress={() => navigation.replace('CourseDetail', { id: c.id, title: `${c.code}${c.section ? ` (${c.section})` : ''}` })}
                left={<Icon name="book-outline" size={22} color={colors.primary} />}
                title={courseTitle(c)} subtitle={`${c.student_count} students  ·  select one or several`} />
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
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {bulkIds ? (
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="people" size={20} color={colors.primary} />
          </View>
        ) : <Avatar name={student!.name} />}
        <View style={{ flex: 1 }}>
          {bulkIds ? (
            <>
              <Text style={styles.title}>{bulkIds.length} students selected</Text>
              <Text style={styles.sub} numberOfLines={3}>{(params.studentNames || []).join(', ')}</Text>
            </>
          ) : (
            <>
              <Text style={styles.title}>{student!.name}</Text>
              <Text style={styles.sub}>{student!.student_no ? `${student!.student_no}  ·  ` : ''}Advisor: {student!.advisor || 'not assigned yet'}</Text>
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
      <Button title={bulkIds ? `Send ${bulkIds.length} concerns to advisors` : 'Send to advisor'} icon="paper-plane-outline" onPress={save} loading={busy}
        disabled={!category || needsDetails} />
      <Text style={[styles.hint, { textAlign: 'center' }]}>
        {bulkIds ? "Each concern goes to that student's own advisor, who will contact them." : "The student's advisor will contact them and arrange counselling."}
      </Text>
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
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <Avatar name={studentName} />
        <View style={{ flex: 1 }}>
          <Text style={styles.sub}>{editing ? 'Reschedule counselling with' : 'Counselling appointment with'}</Text>
          <Text style={styles.title}>{studentName}</Text>
        </View>
      </Card>
      <ErrorText text={error} />
      <DateTimeField label="Date and time" value={when} onChange={setWhen} />
      <Choice label="Meeting type" options={MODES} value={mode} onChange={setMode} />
      <Field label={mode === 'online' ? 'Meeting link' : 'Location'} value={location} onChangeText={setLocation}
        placeholder={mode === 'online' ? 'https://...' : mode === 'phone' ? 'Optional' : 'e.g. Office 2-115'} autoCapitalize="none" />
      <Field label="Notes for the session" value={notes} onChangeText={setNotes} multiline />
      <Button title={editing ? 'Save new time' : 'Book appointment'} icon="calendar" onPress={save} loading={busy} />
      <Text style={[styles.hint, { textAlign: 'center' }]}>Call the student first to agree on a time that suits them.</Text>
    </Screen>
  );
}
