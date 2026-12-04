import React, { useLayoutEffect, useState } from 'react';
import { FlatList, Linking, Platform, RefreshControl, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { api, BASE_URL, Course, courseTitle, RosterStudent, RosterUploadSummary } from '../api';
import {
  Avatar, Badge, Button, Card, Empty, ErrorText, Field, HeaderIcon, Icon, ListItem, Loading, Screen, SearchBar, SectionTitle, Step,
  Text, colors, confirm, notify, styles, useLoad, useFrame, Pressable, useBottomSpace
} from '../ui';
import { FilePickBox, STUDENT_LIST_TYPES, UploadSummaryCard } from '../components';

// ---------- My courses ----------
export function CoursesScreen({ navigation }: any) {
  const frame = useFrame();
  const bottom = useBottomSpace();
  const list = useLoad(() => api.get<Course[]>('/courses'));
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => <HeaderIcon icon="add-circle-outline" label="Add a course" onPress={() => navigation.navigate('CourseForm')} />,
    });
  }, [navigation]);
  return (
    <View style={styles.screen}>
      <ErrorText text={list.error} />
      <FlatList
        data={list.data || []}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={{ ...frame, paddingTop: 16, paddingBottom: 16 + bottom }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <View>
            <Empty icon="book-outline" text="Add the courses you teach, then upload each course's student list. You can then raise concerns about students in one tap." />
            <Button title="Add a course" icon="add" onPress={() => navigation.navigate('CourseForm')} />
          </View>
        )}
        renderItem={({ item: c }) => (
          <ListItem
            onPress={() => navigation.navigate('CourseDetail', { id: c.id, title: `${c.code}${c.section ? ` (${c.section})` : ''}` })}
            left={
              <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="book" size={20} color={colors.primary} />
              </View>
            }
            title={`${c.code}${c.section ? `  ·  Section ${c.section}` : ''}`}
            subtitle={c.name}
            meta={`${c.student_count} student${c.student_count === 1 ? '' : 's'}`}
            right={c.active_concerns ? <Badge value="open" label={`${c.active_concerns} open`} /> : undefined}
          />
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
      <Button title="Save course" icon="checkmark" onPress={save} loading={busy} disabled={!f.code.trim() || !f.name.trim()} />
    </Screen>
  );
}

// ---------- Roster: tap a student (or select several) to raise a concern ----------
export function CourseDetailScreen({ route, navigation }: any) {
  const frame = useFrame();
  const bottom = useBottomSpace();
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
        <Pressable onPress={() => { setSelecting((v) => !v); setSelected(new Set()); }} style={{ paddingHorizontal: 12 }} hitSlop={8}>
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 15 }}>{selecting ? 'Cancel' : 'Select'}</Text>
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
        contentContainerStyle={{ ...frame, paddingTop: 16, paddingBottom: (selecting ? 110 : 48) + bottom }}
        refreshControl={<RefreshControl refreshing={data.loading} onRefresh={data.reload} />}
        ListHeaderComponent={
          <View>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="book" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{course!.label}</Text>
                  <Text style={styles.sub}>{data.data.students.length} student{data.data.students.length === 1 ? '' : 's'} enrolled</Text>
                </View>
              </View>
              <Button title="Upload student list" icon="cloud-upload-outline" variant="secondary" style={{ marginTop: 14 }}
                onPress={() => navigation.navigate('RosterUpload', { id, label: course!.label })} />
            </Card>
            <Text style={[styles.hint, { marginBottom: 10, marginTop: 2 }]}>
              {selecting ? 'Tap students to select them, then raise one concern for all.' : 'Tap a student to raise a concern, or use Select for several at once.'}
            </Text>
            {data.data.students.length > 8 ? <SearchBar value={q} onChangeText={setQ} placeholder="Find in this course" /> : null}
          </View>
        }
        ListEmptyComponent={<Empty icon="people-outline" text="No students yet. Upload the course's student list from Excel, or add students by ID below." />}
        renderItem={({ item: s }) => {
          const on = selected.has(s.id);
          return (
            <ListItem
              onPress={() => (selecting ? toggle(s.id) : raiseFor([s]))}
              style={on ? { borderColor: colors.primary, backgroundColor: colors.primaryLight } : undefined}
              left={selecting ? (
                <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: on ? colors.primary : colors.borderStrong,
                  backgroundColor: on ? colors.primary : colors.card, alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <Icon name="checkmark" size={16} color="#fff" /> : null}
                </View>
              ) : <Avatar name={s.name} />}
              title={s.name}
              subtitle={`${s.student_no}  ·  ${s.program_code}`}
              meta={`Advisor: ${s.faculty_name || 'not assigned yet'}`}
              right={s.active_concerns ? <Badge value="open" label="Concern raised" /> : undefined}
            />
          );
        }}
        ListFooterComponent={selecting ? undefined : (
          <View>
            <SectionTitle>Add a student by ID</SectionTitle>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Field label="Student ID" value={addNo} onChangeText={setAddNo} autoCapitalize="none" placeholder="e.g. 441000101" />
              </View>
              <Button title="Add" icon="add" variant="secondary" onPress={addStudent} disabled={!addNo.trim()} style={{ marginTop: 21 }} />
            </View>
            <Button title="Delete course" icon="trash-outline" variant="danger" onPress={removeCourse} style={{ marginTop: 16 }} />
          </View>
        )}
      />
      {selecting ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: colors.card,
          borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button icon="flag-outline" title={selected.size ? `Raise concern for ${selected.size} student${selected.size === 1 ? '' : 's'}` : 'Select students'}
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
      if (dryRun) form.append('dry_run', 'true');
      const s = await api.upload<RosterUploadSummary>(`/courses/${id}/upload`, form);
      if (dryRun) setPreview(s); else { setResult(s); setPreview(null); }
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const shown = result || preview;

  return (
    <Screen>
      <Card>
        <Step n={1} title="Prepare the class list">
          <Text style={styles.sub}>
            Use the class list from the university system as it is: Excel, PDF or web page. An ID column is enough
            for students already in the system; new students need Name and Major (or Program) too, and are added
            without an advisor until their advisor uploads them.
          </Text>
          <Button title="Download template" icon="download-outline" variant="secondary" small style={{ alignSelf: 'flex-start', marginTop: 10 }}
            onPress={() => Linking.openURL(`${BASE_URL}/api/public/roster-template`)} />
        </Step>
        <Step n={2} title={`Select the file for ${label}`}>
          <FilePickBox fileName={file?.name} onPress={pick} />
        </Step>
        <Step n={3} title="Check, then add">
          <Text style={styles.sub}>Checking shows what will change before anything is saved.</Text>
          {file && !result ? (
            <Button title="Check file" icon="search-outline" variant="secondary" onPress={() => send(true)} loading={busy && !preview} style={{ marginTop: 10 }} />
          ) : null}
        </Step>
      </Card>
      <ErrorText text={error} />
      {shown ? (
        <UploadSummaryCard title={result ? 'Class list updated' : 'Check result'} errors={shown.errors} counts={[
          { n: shown.enrolled, label: result ? 'Added' : 'To add', tone: 'ok' },
          { n: shown.already, label: 'Already enrolled', tone: 'info' },
          { n: shown.skipped, label: 'Problems', tone: shown.skipped ? 'danger' : 'muted' },
        ]} />
      ) : null}
      {shown?.created ? <Text style={[styles.hint, { marginTop: -2, marginBottom: 8 }]}>{shown.created} of these {result ? 'were' : 'will be'} new to the system.</Text> : null}
      {preview && preview.enrolled > 0 ? (
        <Button title={`Add ${preview.enrolled} student${preview.enrolled === 1 ? '' : 's'} to the course`} icon="checkmark" onPress={() => send(false)} loading={busy} />
      ) : null}
      {result ? <Button title="Back to course" icon="arrow-back" onPress={() => navigation.goBack()} /> : null}
    </Screen>
  );
}

export { courseTitle };
