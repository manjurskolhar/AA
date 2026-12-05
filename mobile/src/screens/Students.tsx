import React, { useLayoutEffect, useState } from 'react';
import { FlatList, Linking, Platform, RefreshControl, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { api, BASE_URL, Program, qs, Student, StudentDetail, UploadSummary, User } from '../api';
import { useAuth } from '../auth';
import { AppointmentRow, ContactButtons, STUDENT_LIST_TYPES, FilePickBox, UploadSummaryCard } from '../components';
import {
  Avatar, Badge, Button, Card, Choice, Empty, ErrorText, Field, HeaderIcon, Icon, ListItem, Loading, Notice, ProfileHeader, Row, Screen,
  SearchBar, SectionTitle, Segmented, Step, Text, colors, confirm, formatDate, formatDateTime, humanize, notify, programLabel, styles, useLoad, useColumns, useFrame, Pressable, useBottomSpace
} from '../ui';

// ---------- List ----------
export function StudentsScreen({ navigation }: any) {
  const frame = useFrame();
  const bottom = useBottomSpace();
  const { listKey, listProps, itemStyle } = useColumns();
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [needsHelp, setNeedsHelp] = useState(false);
  const list = useLoad(() => api.get<Student[]>(`/students${qs({ q, needs_help: needsHelp ? 1 : undefined })}`), [q, needsHelp]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row' }}>
          <HeaderIcon icon="cloud-upload-outline" label="Upload from Excel" onPress={() => navigation.navigate('UploadStudents')} />
          <HeaderIcon icon="person-add-outline" label="Add student" onPress={() => navigation.navigate('AddStudent')} />
        </View>
      ),
    });
  }, [navigation, user]);

  return (
    <View style={styles.screen}>
      <View style={{ ...frame, paddingTop: 16, paddingBottom: 4 }}>
        <SearchBar value={q} onChangeText={setQ} placeholder="Search by name, student ID or email" />
        <Segmented
          options={[{ value: 'all', label: 'All' }, { value: 'help', label: 'Needs counselling' }]}
          value={needsHelp ? 'help' : 'all'} onChange={(v) => setNeedsHelp(v === 'help')}
        />
        <ErrorText text={list.error} />
        {list.data?.length ? (
          <Text style={[styles.meta, { marginTop: 0, marginBottom: 6 }]}>{list.data.length} student{list.data.length === 1 ? '' : 's'}</Text>
        ) : null}
      </View>
      <FlatList
        key={listKey}
        {...listProps}
        data={list.data || []}
        keyExtractor={(s) => String(s.id)}
        contentContainerStyle={{ ...frame, paddingBottom: 48 + bottom }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <View>
            <Empty icon={q ? 'search-outline' : 'people-outline'}
              text={q ? 'No students match your search.' : needsHelp ? 'No students currently need counselling.'
                : user?.role === 'faculty' ? 'You have no advisees yet. Upload your list from Excel to get started.' : 'No students yet.'} />
            {!q && !needsHelp && user?.role === 'faculty' ? (
              <Button title="Upload advisees from Excel" icon="cloud-upload-outline" onPress={() => navigation.navigate('UploadStudents')} />
            ) : null}
          </View>
        )}
        renderItem={({ item: s }) => (
          <View style={itemStyle}>
          <ListItem
            onPress={() => navigation.navigate('StudentDetail', { id: s.id })}
            left={<Avatar name={s.name} />}
            title={s.name}
            subtitle={`${s.student_no}  ·  ${s.program_code}`}
            meta={user?.role !== 'faculty' ? (s.faculty_name ? `Advisor: ${s.faculty_name}` : 'No advisor assigned') : undefined}
            right={s.open_cases ? <Badge value="open" label={`${s.open_cases} open`} /> : undefined}
          />
          </View>
        )}
      />
    </View>
  );
}

// ---------- Detail ----------
/** One figure from the university's records (GPA, hours, status), shown as a small tile. */
function Fact({ label, value, small }: { label: string; value?: string | null; small?: boolean }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 10 }}>
      <Text style={{ fontSize: 11.5, color: colors.muted }} numberOfLines={1}>{label}</Text>
      <Text style={{ fontSize: small ? 14 : 18, fontWeight: '700', color: colors.text, marginTop: 2 }} numberOfLines={2}>{value || '-'}</Text>
    </View>
  );
}

export function StudentDetailScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const { id } = route.params;
  const st = useLoad(() => api.get<StudentDetail>(`/students/${id}`), [id]);
  const faculty = useLoad(
    () => (user?.role === 'faculty' ? Promise.resolve([] as User[]) : api.get<User[]>('/users?role=faculty')),
    [user?.role],
  );
  const s = st.data;
  if (!s) return st.error ? <Screen><ErrorText text={st.error} /></Screen> : <Loading />;

  const reassign = async (fid: number) => {
    if (fid === s.faculty_id) return;
    try {
      await api.put(`/students/${s.id}`, { faculty_id: fid });
      st.reload();
    } catch (e: any) { notify('Could not reassign', e.message); }
  };
  const remove = async () => {
    if (!(await confirm('Remove student', `Remove ${s.name} and all their counselling records?`, 'Remove'))) return;
    try {
      await api.del(`/students/${s.id}`);
      navigation.goBack();
    } catch (e: any) { notify('Could not remove', e.message); }
  };

  return (
    <Screen>
      <Card>
        <ProfileHeader name={s.name} lines={[`Student ID ${s.student_no}`, `${s.program_name} (${s.program_code})`]} />
        <ContactButtons phone={s.phone} email={s.email} />
        {s.gpa || s.earned_hours || s.academic_status ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            <Fact label="GPA" value={s.gpa} />
            <Fact label="Earned hours" value={s.earned_hours} />
            <Fact label="Status" value={s.academic_status} small />
          </View>
        ) : null}
        <View style={{ marginTop: 14 }}>
          <Row label="College" value={s.college_name} />
          <Row label="Campus" value={s.campus} />
          <Row label="Major" value={s.major && s.major !== s.program_name ? s.major : null} />
          <Row label="Department" value={s.department && s.department !== s.program_name ? s.department : null} />
          <Row label="Level" value={s.level} />
          <Row label="Phone" value={s.phone} />
          <Row label="Email" value={s.email} />
          <Row label="Advisor" value={s.faculty_name || 'Not assigned'} />
        </View>
      </Card>

      <Button title="Raise a concern" icon="flag-outline" onPress={() => navigation.navigate('RaiseCase', { studentId: s.id, studentName: s.name })} />

      <SectionTitle>Concerns</SectionTitle>
      {s.cases.length === 0 ? <Card><Empty icon="checkmark-circle-outline" text="No concerns have been raised about this student." /></Card> : null}
      {s.cases.map((k) => (
        <Card key={k.id} onPress={() => navigation.navigate('CaseDetail', { id: k.id })}>
          <View style={[styles.rowBetween, { alignItems: 'flex-start' }]}>
            <Text style={[styles.title, { flex: 1 }]}>{k.course || 'General concern'}</Text>
            <Badge value={k.status} />
          </View>
          <Text style={styles.sub} numberOfLines={2}>{k.marks ? `Marks ${k.marks}  ·  ` : ''}{k.reason}</Text>
          <Text style={styles.meta}>Raised {formatDate(k.created_at)}{k.raised_by_name ? ` by ${k.raised_by_name}` : ''}</Text>
        </Card>
      ))}

      {s.appointments.length ? <SectionTitle>Appointments</SectionTitle> : null}
      {s.appointments.map((a) => (
        <AppointmentRow key={a.id} a={a} title={`${humanize(a.mode)} session`} showStatus
          onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })} />
      ))}

      {user?.role !== 'faculty' && faculty.data?.length ? (
        <>
          <SectionTitle>Advisor</SectionTitle>
          <Choice
            options={faculty.data.filter((f) => f.college_id === s.college_id && f.active).map((f) => ({ value: f.id, label: f.name }))}
            value={s.faculty_id ?? null} onChange={reassign}
          />
        </>
      ) : null}
      {user?.role !== 'assistant' ? <Button title="Remove student" icon="trash-outline" variant="danger" onPress={remove} style={{ marginTop: 24 }} /> : null}
    </Screen>
  );
}

/** Admin/assistant pick which faculty member students go to. */
function FacultyChooser({ value, onChange }: { value: number | null; onChange: (id: number) => void }) {
  const fac = useLoad(() => api.get<User[]>('/users?role=faculty'));
  return (
    <Choice label="Advisor (faculty member who counsels them)" value={value}
      options={(fac.data || []).filter((f) => f.active).map((f) => ({ value: f.id, label: f.name }))} onChange={onChange} />
  );
}

// ---------- Add ----------
export function AddStudentScreen({ navigation }: any) {
  const { user } = useAuth();
  const [f, setF] = useState({ student_no: '', name: '', phone: '', email: '', level: '' });
  const [programId, setProgramId] = useState<number | null>(user?.role === 'assistant' ? user.program_id ?? null : null);
  const [facultyId, setFacultyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const programs = useLoad(() => api.get<Program[]>('/programs'));
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await api.post<Student>('/students', { ...f, program_id: programId, faculty_id: facultyId });
      navigation.replace('StudentDetail', { id: s.id });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const programOptions = (programs.data || [])
    .filter((p) => user?.role !== 'assistant' || p.id === user.program_id)
    .map((p) => ({ value: p.id, label: user?.role === 'admin' ? `${p.code}  ·  ${p.college_name}` : programLabel(p.code, p.name) }));

  return (
    <Screen>
      <ErrorText text={error} />
      <Field label="Student ID *" value={f.student_no} onChangeText={set('student_no')} autoCapitalize="none" />
      <Field label="Full name *" value={f.name} onChangeText={set('name')} />
      <Choice label="Program *" options={programOptions} value={programId} onChange={setProgramId} />
      {user?.role !== 'faculty' ? <FacultyChooser value={facultyId} onChange={setFacultyId} /> : null}
      <Field label="Mobile" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Level / year" value={f.level} onChangeText={set('level')} />
      <Button title="Save student" icon="checkmark" onPress={save} loading={busy} disabled={!f.student_no || !f.name || !programId} />
    </Screen>
  );
}

// ---------- Excel upload ----------
type Picked = { name: string; uri: string; mimeType?: string; file?: File };

export function UploadStudentsScreen({ navigation }: any) {
  const { user } = useAuth();
  const [file, setFile] = useState<Picked | null>(null);
  const [facultyId, setFacultyId] = useState<number | null>(null);
  const [preview, setPreview] = useState<UploadSummary | null>(null);
  const [result, setResult] = useState<UploadSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: STUDENT_LIST_TYPES,
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setFile({ name: a.name, uri: a.uri, mimeType: a.mimeType, file: (a as any).file });
    setPreview(null);
    setResult(null);
    setError(null);
  };

  const send = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      if (Platform.OS === 'web' && file.file) form.append('file', file.file, file.name);
      else form.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as any);
      if (facultyId) form.append('faculty_id', String(facultyId));
      if (dryRun) form.append('dry_run', 'true');
      const summary = await api.upload<UploadSummary>('/students/upload', form);
      if (dryRun) setPreview(summary);
      else { setResult(summary); setPreview(null); }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const templateUrl = `${BASE_URL}/api/public/template${qs({ college_id: user?.college_id })}`;
  const needsFaculty = user?.role !== 'faculty';
  const shown = result || preview;

  return (
    <Screen>
      <Card>
        <Step n={1} title="Get the student list">
          <Text style={styles.sub}>
            Upload the Students Information report as it comes from the university system: Excel, PDF or web page,
            in English or Arabic. ID and Name are needed; Major, Mobile, GPA, Earned Hours and Status are kept too.
            The advisor details at the top of the report are read too. Students already on your list are updated, not duplicated.
          </Text>
          <Text style={[styles.meta, { marginTop: 6 }]}>No report? Fill in the template instead.</Text>
          <Button title="Download template" icon="download-outline" variant="secondary" small style={{ alignSelf: 'flex-start', marginTop: 10 }}
            onPress={() => Linking.openURL(templateUrl)} />
        </Step>

        {needsFaculty ? (
          <Step n={2} title="Choose the advisor">
            <Text style={styles.sub}>
              Leave this empty for the university's advising report: its Academic Advisor Info names the advisor.
            </Text>
            <View style={{ marginTop: 8 }}><FacultyChooser value={facultyId} onChange={(id) => { setFacultyId(id === facultyId ? null : id); setPreview(null); }} /></View>
          </Step>
        ) : null}

        <Step n={needsFaculty ? 3 : 2} title="Select the file">
          <FilePickBox fileName={file?.name} onPress={pick} />
        </Step>

        <Step n={needsFaculty ? 4 : 3} title="Check, then import">
          <Text style={styles.sub}>Checking shows what will change before anything is saved.</Text>
          {file && !result ? (
            <Button title="Check file" icon="search-outline" variant="secondary" onPress={() => send(true)} loading={busy && !preview}
              style={{ marginTop: 10 }} />
          ) : null}
        </Step>
      </Card>

      <ErrorText text={error} />

      {shown?.sheet_advisor || shown?.advisor ? (
        <Card>
          <Text style={styles.title}>Advisor</Text>
          <Text style={styles.sub}>
            {shown.advisor ? `${shown.advisor.name} (${shown.advisor.email})` : ''}
          </Text>
          {shown.sheet_advisor ? (
            <Text style={[styles.meta, { marginTop: 4 }]}>
              {[
                'From the file:',
                shown.sheet_advisor.department,
                shown.sheet_advisor.college,
                shown.sheet_advisor.current_term,
                shown.sheet_advisor.program ? `students without a matching major go to ${shown.sheet_advisor.program}` : null,
              ].filter(Boolean).join('  ·  ')}
            </Text>
          ) : null}
          {(shown.warnings || []).map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
        </Card>
      ) : null}

      {shown ? (
        <UploadSummaryCard title={result ? 'Import complete' : 'Check result'} errors={shown.errors} counts={[
          { n: shown.created, label: result ? 'Added' : 'New', tone: 'ok' },
          { n: shown.updated, label: result ? 'Updated' : 'To update', tone: 'info' },
          { n: shown.skipped, label: 'Problems', tone: shown.skipped ? 'danger' : 'muted' },
        ]} />
      ) : null}

      {preview && preview.created + preview.updated > 0 ? (
        <Button title={`Import ${preview.created + preview.updated} student${preview.created + preview.updated === 1 ? '' : 's'}`}
          icon="checkmark" onPress={() => send(false)} loading={busy} />
      ) : null}
      {result ? <Button title="View students" icon="people-outline" onPress={() => navigation.navigate('Tabs', { screen: 'StudentsTab' })} /> : null}
    </Screen>
  );
}
