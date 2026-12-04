import React, { useLayoutEffect, useState } from 'react';
import { FlatList, Linking, Platform, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { api, BASE_URL, Program, qs, Student, StudentDetail, UploadSummary, User } from '../api';
import { useAuth } from '../auth';
import { ContactButtons } from '../components';
import {
  Badge, Button, Card, Choice, Empty, ErrorText, Field, Loading, Row, Screen, SectionTitle, colors, confirm, formatDate,
  formatDateTime, humanize, notify, styles, useLoad,
} from '../ui';

// ---------- List ----------
export function StudentsScreen({ navigation }: any) {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [needsHelp, setNeedsHelp] = useState(false);
  const list = useLoad(() => api.get<Student[]>(`/students${qs({ q, needs_help: needsHelp ? 1 : undefined })}`), [q, needsHelp]);

  useLayoutEffect(() => {
    if (user?.role === 'admin' || user?.role === 'faculty' || user?.role === 'assistant') {
      navigation.setOptions({
        headerRight: () => (
          <Pressable onPress={() => navigation.navigate('UploadStudents')} style={{ paddingHorizontal: 12 }}>
            <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 16 }}>Upload</Text>
          </Pressable>
        ),
      });
    }
  }, [navigation, user]);

  return (
    <View style={styles.screen}>
      <View style={{ padding: 12, paddingBottom: 4, gap: 8 }}>
        <TextInput
          value={q} onChangeText={setQ} placeholder="Search by name, ID or email" placeholderTextColor="#9AA4AF"
          style={styles.input} autoCapitalize="none" clearButtonMode="while-editing"
        />
        <View style={styles.rowBetween}>
          <Choice
            options={[{ value: 'all', label: 'All students' }, { value: 'help', label: 'Needs counselling' }]}
            value={needsHelp ? 'help' : 'all'} onChange={(v) => setNeedsHelp(v === 'help')}
          />
          <Button title="+ Add" small variant="secondary" onPress={() => navigation.navigate('AddStudent')} style={{ marginTop: -14 }} />
        </View>
      </View>
      <ErrorText text={list.error} />
      <FlatList
        data={list.data || []}
        keyExtractor={(s) => String(s.id)}
        contentContainerStyle={{ padding: 12, paddingTop: 0 }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <View>
            <Empty text={q ? 'No students match your search.' : user?.role === 'faculty' ? 'You have no advisees yet.' : 'No students yet.'} />
            {!q && user?.role === 'faculty' ? (
              <Button title="Upload your advisees (Excel)" onPress={() => navigation.navigate('UploadStudents')} />
            ) : null}
          </View>
        )}
        renderItem={({ item: s }) => (
          <Card onPress={() => navigation.navigate('StudentDetail', { id: s.id })}>
            <View style={styles.rowBetween}>
              <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{s.name}</Text>
              {s.open_cases ? <Badge value="open" label={`${s.open_cases} open`} /> : null}
            </View>
            <Text style={styles.sub}>
              {s.student_no} - {s.program_code}{user?.role !== 'faculty' && s.faculty_name ? ` - Advisor: ${s.faculty_name}` : ''}
            </Text>
          </Card>
        )}
      />
    </View>
  );
}

// ---------- Detail ----------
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
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text }}>{s.name}</Text>
        <Text style={styles.sub}>{s.student_no}</Text>
        <View style={{ marginTop: 10 }}>
          <Row label="Program" value={`${s.program_name} (${s.program_code})`} />
          <Row label="College" value={s.college_name} />
          <Row label="Level" value={s.level} />
          <Row label="Phone" value={s.phone} />
          <Row label="Email" value={s.email} />
          <Row label="Advisor" value={s.faculty_name} />
        </View>
        <ContactButtons phone={s.phone} email={s.email} />
      </Card>

      <Button title="Raise a concern" onPress={() => navigation.navigate('RaiseCase', { studentId: s.id, studentName: s.name })} />

      <SectionTitle>Concerns</SectionTitle>
      {s.cases.length === 0 ? <Empty text="No concerns raised." /> : null}
      {s.cases.map((k) => (
        <Card key={k.id} onPress={() => navigation.navigate('CaseDetail', { id: k.id })}>
          <View style={styles.rowBetween}>
            <Text style={[styles.title, { flex: 1, fontSize: 15 }]}>{k.course || 'General concern'}</Text>
            <Badge value={k.status} />
          </View>
          <Text style={styles.sub} numberOfLines={2}>{k.marks ? `Marks ${k.marks} - ` : ''}{k.reason}</Text>
          <Text style={styles.hint}>Raised {formatDate(k.created_at)}{k.raised_by_name ? ` by ${k.raised_by_name}` : ''}</Text>
        </Card>
      ))}

      {s.appointments.length ? <SectionTitle>Appointments</SectionTitle> : null}
      {s.appointments.map((a) => (
        <Card key={a.id} onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}>
          <View style={styles.rowBetween}>
            <Text style={[styles.title, { fontSize: 15 }]}>{formatDateTime(a.scheduled_at)}</Text>
            <Badge value={a.status} />
          </View>
          <Text style={styles.sub}>{humanize(a.mode)}{a.location ? ` - ${a.location}` : ''}</Text>
        </Card>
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
      {user?.role !== 'assistant' ? <Button title="Remove student" variant="danger" onPress={remove} style={{ marginTop: 20 }} /> : null}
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
    .map((p) => ({ value: p.id, label: user?.role === 'admin' ? `${p.code} - ${p.college_name}` : `${p.code} - ${p.name}` }));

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
      <Button title="Save student" onPress={save} loading={busy} disabled={!f.student_no || !f.name || !programId} />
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
      type: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel',
      ],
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
        <Text style={styles.title}>Upload your advisees</Text>
        <Text style={[styles.sub, { marginTop: 6 }]}>
          Use an Excel (.xlsx) or CSV file with columns: Student ID, Name, Program (code or name), and optionally Email, Phone, Level.
          These are the students you advise and counsel. Students already in your list are updated, not duplicated.
        </Text>
        <Button title="Download the Excel template" variant="ghost" onPress={() => Linking.openURL(templateUrl)} />
      </Card>

      {needsFaculty ? <FacultyChooser value={facultyId} onChange={setFacultyId} /> : null}

      <Button title={file ? `Selected: ${file.name}` : 'Choose Excel file'} variant={file ? 'secondary' : 'primary'} onPress={pick} />
      <ErrorText text={error} />

      {file && !result ? (
        <Button title="Check file" variant="secondary" onPress={() => send(true)} loading={busy && !preview}
          disabled={needsFaculty && !facultyId} />
      ) : null}

      {shown ? (
        <Card style={{ marginTop: 10 }}>
          <Text style={styles.title}>{result ? 'Import finished' : 'Check result'}</Text>
          <Text style={[styles.sub, { marginTop: 6 }]}>
            {shown.total} rows: {shown.created} {result ? 'added' : 'new'}, {shown.updated} {result ? 'updated' : 'to update'}, {shown.skipped} with problems
          </Text>
          {shown.errors.slice(0, 50).map((e, i) => (
            <Text key={i} style={{ color: colors.danger, marginTop: 6, fontSize: 14 }}>
              Row {e.row}{e.student_no ? ` (${e.student_no})` : ''}: {e.message}
            </Text>
          ))}
          {shown.errors.length > 50 ? <Text style={styles.hint}>...and {shown.errors.length - 50} more</Text> : null}
        </Card>
      ) : null}

      {preview && preview.created + preview.updated > 0 ? (
        <Button title={`Import ${preview.created + preview.updated} students`} onPress={() => send(false)} loading={busy} />
      ) : null}
      {result ? <Button title="View students" onPress={() => navigation.navigate('Tabs', { screen: 'StudentsTab' })} /> : null}
    </Screen>
  );
}
