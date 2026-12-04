import React, { useLayoutEffect, useState } from 'react';
import { FlatList, Linking, Platform, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { api, BASE_URL, Course, courseTitle, RosterStudent, RosterUploadSummary } from '../api';
import {
  Badge, Button, Card, Empty, ErrorText, Field, Loading, Screen, colors, confirm, notify, styles, useLoad,
} from '../ui';

// ---------- My courses ----------
export function CoursesScreen({ navigation }: any) {
  const list = useLoad(() => api.get<Course[]>('/courses'));
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => navigation.navigate('CourseForm')} style={{ paddingHorizontal: 12 }}>
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 16 }}>+ Add</Text>
        </Pressable>
      ),
    });
  }, [navigation]);
  return (
    <View style={styles.screen}>
      <ErrorText text={list.error} />
      <FlatList
        data={list.data || []}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={{ padding: 12 }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <View>
            <Empty text="Add the courses you teach, then upload each course's student list." />
            <Button title="Add a course" onPress={() => navigation.navigate('CourseForm')} />
          </View>
        )}
        renderItem={({ item: c }) => (
          <Card onPress={() => navigation.navigate('CourseDetail', { id: c.id, title: `${c.code}${c.section ? ` (${c.section})` : ''}` })}>
            <View style={styles.rowBetween}>
              <Text style={[styles.title, { flex: 1 }]}>{c.code}{c.section ? ` - section ${c.section}` : ''}</Text>
              {c.active_concerns ? <Badge value="open" label={`${c.active_concerns} concerns`} /> : null}
            </View>
            <Text style={styles.sub}>{c.name}</Text>
            <Text style={styles.hint}>{c.student_count} students</Text>
          </Card>
        )}
      />
    </View>
  );
}

export function CourseFormScreen({ navigation }: any) {
  const [f, setF] = useState({ code: '', name: '', section: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await api.post<Course>('/courses', f);
      navigation.replace('CourseDetail', { id: c.id, title: `${c.code}${c.section ? ` (${c.section})` : ''}` });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <ErrorText text={error} />
      <Field label="Course code *" value={f.code} onChangeText={(v) => setF({ ...f, code: v })} autoCapitalize="characters" placeholder="e.g. MATH 106" />
      <Field label="Course name *" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="e.g. Calculus I" />
      <Field label="Section" value={f.section} onChangeText={(v) => setF({ ...f, section: v })} placeholder="e.g. 101" />
      <Button title="Save course" onPress={save} loading={busy} disabled={!f.code.trim() || !f.name.trim()} />
    </Screen>
  );
}

// ---------- Roster: tap a student (or select several) to raise a concern ----------
export function CourseDetailScreen({ route, navigation }: any) {
  const { id } = route.params;
  const data = useLoad(() => api.get<{ course: Course & { label: string }; students: RosterStudent[] }>(`/courses/${id}/students`), [id]);
  const [q, setQ] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [addNo, setAddNo] = useState('');
  const course = data.data?.course;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => { setSelecting((v) => !v); setSelected(new Set()); }} style={{ paddingHorizontal: 12 }}>
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 16 }}>{selecting ? 'Cancel' : 'Select'}</Text>
        </Pressable>
      ),
    });
  }, [navigation, selecting]);

  if (!data.data) return data.error ? <Screen><ErrorText text={data.error} /></Screen> : <Loading />;
  const students = data.data.students.filter((s) => !q || `${s.name} ${s.student_no}`.toLowerCase().includes(q.toLowerCase()));

  const toggle = (sid: number) => {
    const next = new Set(selected);
    if (next.has(sid)) next.delete(sid); else next.add(sid);
    setSelected(next);
  };
  const raiseFor = (list: RosterStudent[]) => {
    navigation.navigate('RaiseCase', {
      courseId: course!.id, courseLabel: course!.label,
      ...(list.length === 1
        ? { studentId: list[0].id, studentName: list[0].name, advisor: list[0].faculty_name }
        : { studentIds: list.map((s) => s.id), studentNames: list.map((s) => s.name) }),
    });
    setSelecting(false);
    setSelected(new Set());
  };
  const addStudent = async () => {
    try {
      await api.post(`/courses/${id}/students`, { student_no: addNo.trim() });
      setAddNo('');
      data.reload();
    } catch (e: any) { notify('Could not add', e.message); }
  };
  const removeCourse = async () => {
    if (!(await confirm('Delete course', `Delete ${course!.label} and its student list? Concerns already raised are kept.`, 'Delete'))) return;
    try { await api.del(`/courses/${id}`); navigation.goBack(); } catch (e: any) { notify('Could not delete', e.message); }
  };

  return (
    <View style={styles.screen}>
      <FlatList
        data={students}
        keyExtractor={(s) => String(s.id)}
        contentContainerStyle={{ padding: 12, paddingBottom: selecting ? 100 : 40 }}
        refreshControl={<RefreshControl refreshing={data.loading} onRefresh={data.reload} />}
        ListHeaderComponent={
          <View>
            <Text style={styles.title}>{course!.label}</Text>
            <Text style={[styles.sub, { marginBottom: 10 }]}>
              {data.data.students.length} students - {selecting ? 'tap students to select them' : 'tap a student to raise a concern'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <Button title="Upload student list" small style={{ flex: 1 }} onPress={() => navigation.navigate('RosterUpload', { id, label: course!.label })} />
            </View>
            {data.data.students.length > 8 ? (
              <TextInput value={q} onChangeText={setQ} placeholder="Find in this course" placeholderTextColor="#9AA4AF"
                style={[styles.input, { marginBottom: 10 }]} autoCapitalize="none" />
            ) : null}
          </View>
        }
        ListEmptyComponent={<Empty text="No students yet. Upload the course's student list (Excel) or add students by ID below." />}
        renderItem={({ item: s }) => {
          const on = selected.has(s.id);
          return (
            <Card onPress={() => (selecting ? toggle(s.id) : raiseFor([s]))}
              style={on ? { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primaryLight } : undefined}>
              <View style={styles.rowBetween}>
                {selecting ? (
                  <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.primary,
                    backgroundColor: on ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    {on ? <Text style={{ color: '#fff', fontWeight: '700' }}>✓</Text> : null}
                  </View>
                ) : null}
                <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{s.name}</Text>
                {s.active_concerns ? <Badge value="open" label="Concern raised" /> : null}
              </View>
              <Text style={styles.sub}>{s.student_no} - {s.program_code}</Text>
              <Text style={styles.hint}>Advisor: {s.faculty_name || 'not assigned yet'}</Text>
            </Card>
          );
        }}
        ListFooterComponent={selecting ? undefined : (
          <View style={{ marginTop: 16 }}>
            <Field label="Add a student by ID" value={addNo} onChangeText={setAddNo} autoCapitalize="none" placeholder="e.g. 441000101" />
            <Button title="Add to course" small variant="secondary" onPress={addStudent} disabled={!addNo.trim()} />
            <Button title="Delete course" small variant="danger" onPress={removeCourse} style={{ marginTop: 24 }} />
          </View>
        )}
      />
      {selecting ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, backgroundColor: colors.bg,
          borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button title={selected.size ? `Raise concern for ${selected.size} student${selected.size === 1 ? '' : 's'}` : 'Select students'}
            disabled={!selected.size} onPress={() => raiseFor(data.data!.students.filter((s) => selected.has(s.id)))} />
        </View>
      ) : null}
    </View>
  );
}

// ---------- Roster upload ----------
type Picked = { name: string; uri: string; mimeType?: string; file?: File };

export function RosterUploadScreen({ route, navigation }: any) {
  const { id, label } = route.params;
  const [file, setFile] = useState<Picked | null>(null);
  const [preview, setPreview] = useState<RosterUploadSummary | null>(null);
  const [result, setResult] = useState<RosterUploadSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel'],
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
      if (dryRun) form.append('dry_run', 'true');
      const s = await api.upload<RosterUploadSummary>(`/courses/${id}/upload`, form);
      if (dryRun) setPreview(s); else { setResult(s); setPreview(null); }
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const shown = result || preview;

  return (
    <Screen>
      <Card>
        <Text style={styles.title}>Student list for {label}</Text>
        <Text style={[styles.sub, { marginTop: 6 }]}>
          Excel (.xlsx) or CSV with a Student ID column. Students not in the system yet need Name and Program columns too;
          they are added without an advisor until their advisor uploads them.
        </Text>
        <Button title="Download the Excel template" variant="ghost" onPress={() => Linking.openURL(`${BASE_URL}/api/public/roster-template`)} />
      </Card>
      <Button title={file ? `Selected: ${file.name}` : 'Choose Excel file'} variant={file ? 'secondary' : 'primary'} onPress={pick} />
      <ErrorText text={error} />
      {file && !result ? <Button title="Check file" variant="secondary" onPress={() => send(true)} loading={busy && !preview} /> : null}
      {shown ? (
        <Card style={{ marginTop: 10 }}>
          <Text style={styles.title}>{result ? 'Import finished' : 'Check result'}</Text>
          <Text style={[styles.sub, { marginTop: 6 }]}>
            {shown.total} rows: {shown.enrolled} {result ? 'added to the course' : 'to add'}
            {shown.created ? ` (${shown.created} new to the system)` : ''}, {shown.already} already in the course, {shown.skipped} with problems
          </Text>
          {shown.errors.slice(0, 50).map((e, i) => (
            <Text key={i} style={{ color: colors.danger, marginTop: 6, fontSize: 14 }}>
              Row {e.row}{e.student_no ? ` (${e.student_no})` : ''}: {e.message}
            </Text>
          ))}
        </Card>
      ) : null}
      {preview && preview.enrolled > 0 ? <Button title={`Add ${preview.enrolled} students to the course`} onPress={() => send(false)} loading={busy} /> : null}
      {result ? <Button title="Back to course" onPress={() => navigation.goBack()} /> : null}
    </Screen>
  );
}

export { courseTitle };
