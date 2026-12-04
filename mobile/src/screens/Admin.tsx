import React, { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { api, College, Program, Role, User } from '../api';
import { useAuth } from '../auth';
import {
  Badge, Button, Card, Choice, Empty, ErrorText, Field, Row, Screen, SectionTitle, colors, confirm, notify, styles, useLoad,
} from '../ui';

const ROLE_LABEL: Record<Role, string> = { admin: 'Administrator', assistant: 'Assistant Admin', faculty: 'Faculty' };

export function MoreScreen({ navigation }: any) {
  const { user, signOut } = useAuth();
  const item = (title: string, sub: string, screen: string, params?: object) => (
    <Card onPress={() => navigation.navigate(screen, params)}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.sub}>{sub}</Text>
    </Card>
  );
  return (
    <Screen>
      {user?.role === 'admin' ? (
        <>
          <SectionTitle>Status</SectionTitle>
          {item('Status of colleges and programs', 'How many concerns are waiting, booked and solved', 'CollegeStatus')}
          <SectionTitle>Administration</SectionTitle>
          {item('Colleges and programs', 'Set up the colleges and the programs under them', 'Colleges')}
          {item('Assistant administrators', 'One per program, under each college', 'Users', { role: 'assistant' })}
          {item('Faculty', 'Advisors and course teachers', 'Users', { role: 'faculty' })}
          {item('Administrators', 'People with full access', 'Users', { role: 'admin' })}
        </>
      ) : null}
      {user?.role === 'assistant' ? (
        <>
          <SectionTitle>Status</SectionTitle>
          {item('Status by faculty', `Which advisors in ${user.program_name || 'your program'} have solved their concerns`, 'AdvisorStatus')}
          <SectionTitle>Your college</SectionTitle>
          {item('Faculty', `Faculty members in ${user.college_name || 'your college'}`, 'Users', { role: 'faculty' })}
        </>
      ) : null}
      {user?.role === 'faculty' ? (
        <>
          <SectionTitle>Students</SectionTitle>
          {item('Upload my advisees', 'Import the students you counsel from an Excel sheet', 'UploadStudents')}
        </>
      ) : null}
      <SectionTitle>Account</SectionTitle>
      <Card>
        <Text style={styles.title}>{user?.name}</Text>
        <Text style={styles.sub}>{user?.email}</Text>
        <Text style={styles.sub}>{user && ROLE_LABEL[user.role]}{user?.program_name ? ` - ${user.program_name}` : ''}</Text>
      </Card>
      {item('Change password', 'Use at least 8 characters', 'ChangePassword')}
      <Button title="Sign out" variant="danger" onPress={async () => { if (await confirm('Sign out', 'Sign out of this device?', 'Sign out')) signOut(); }} />
    </Screen>
  );
}

export function UsersScreen({ route, navigation }: any) {
  const role: Role = route.params?.role || 'faculty';
  const list = useLoad(() => api.get<User[]>(`/users?role=${role}`), [role]);
  return (
    <Screen>
      <Button title={`+ Add ${ROLE_LABEL[role].toLowerCase()}`} onPress={() => navigation.navigate('UserForm', { role })} />
      <ErrorText text={list.error} />
      {list.data?.length === 0 ? <Empty text="Nobody here yet." /> : null}
      {list.data?.map((u) => (
        <Card key={u.id} onPress={() => navigation.navigate('UserForm', { role, user: u })}>
          <View style={styles.rowBetween}>
            <Text style={[styles.title, { flex: 1 }]}>{u.name}</Text>
            {!u.active ? <Badge value="cancelled" label="Inactive" /> : null}
          </View>
          <Text style={styles.sub}>{u.email}</Text>
          <Text style={styles.sub}>
            {[u.program_name, u.college_name].filter(Boolean).join(' - ')}
            {role === 'faculty' ? `${u.college_name ? ' - ' : ''}${u.student_count} advisees` : ''}
          </Text>
        </Card>
      ))}
    </Screen>
  );
}

export function UserFormScreen({ route, navigation }: any) {
  const { user: me } = useAuth();
  const role: Role = route.params.role;
  const existing: User | undefined = route.params.user;
  const [f, setF] = useState({ name: existing?.name || '', email: existing?.email || '', phone: existing?.phone || '', password: '' });
  const [collegeId, setCollegeId] = useState<number | null>(existing?.college_id ?? null);
  const [programId, setProgramId] = useState<number | null>(existing?.program_id ?? null);
  const [active, setActive] = useState(existing?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const colleges = useLoad(() => (me?.role === 'admin' ? api.get<College[]>('/colleges') : Promise.resolve([])));
  const programs = useLoad(() => (me?.role === 'admin' ? api.get<Program[]>('/programs') : Promise.resolve([])));
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await api.put(`/users/${existing.id}`, { name: f.name, phone: f.phone, active, password: f.password || undefined });
      } else {
        await api.post('/users', { ...f, role, college_id: collegeId, program_id: programId });
        notify('Account created', `Share the email and password with ${f.name}. They can change the password after signing in.`);
      }
      navigation.goBack();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const programOptions = (programs.data || [])
    .filter((p) => !collegeId || p.college_id === collegeId)
    .map((p) => ({ value: p.id, label: `${p.code} - ${p.name}` }));

  return (
    <Screen>
      <ErrorText text={error} />
      <Field label="Full name *" value={f.name} onChangeText={set('name')} />
      <Field label="Email *" value={f.email} onChangeText={set('email')} editable={!existing} autoCapitalize="none" keyboardType="email-address" />
      <Field label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label={existing ? 'New password (leave empty to keep)' : 'Temporary password *'} value={f.password}
        onChangeText={set('password')} secureTextEntry hint="At least 8 characters" />

      {!existing && me?.role === 'admin' && role !== 'admin' ? (
        <>
          <Choice label="College *" options={(colleges.data || []).map((c) => ({ value: c.id, label: c.name }))}
            value={collegeId} onChange={(v) => { setCollegeId(v); setProgramId(null); }} />
          {role === 'assistant' ? (
            <Choice label="Program *" options={programOptions} value={programId} onChange={setProgramId} />
          ) : null}
        </>
      ) : null}
      {existing ? (
        <>
          <Row label="College" value={existing.college_name} />
          <Row label="Program" value={existing.program_name} />
          <View style={[styles.rowBetween, { marginVertical: 14 }]}>
            <Text style={{ color: colors.text, fontSize: 16 }}>Account active</Text>
            <Switch value={active} onValueChange={setActive} />
          </View>
        </>
      ) : null}
      <Button title={existing ? 'Save changes' : 'Create account'} onPress={save} loading={busy}
        disabled={!f.name || !f.email || (!existing && !f.password)} />
    </Screen>
  );
}

export function CollegesScreen() {
  const colleges = useLoad(() => api.get<College[]>('/colleges'));
  const programs = useLoad(() => api.get<Program[]>('/programs'));
  const [newCollege, setNewCollege] = useState('');
  const [adding, setAdding] = useState<number | null>(null);
  const [prog, setProg] = useState({ name: '', code: '' });
  const [error, setError] = useState<string | null>(null);
  const reload = () => { colleges.reload(); programs.reload(); };

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); reload(); } catch (e: any) { setError(e.message); }
  };
  const addCollege = () => run(async () => { await api.post('/colleges', { name: newCollege }); setNewCollege(''); });
  const addProgram = (collegeId: number) => run(async () => {
    await api.post('/programs', { ...prog, college_id: collegeId });
    setProg({ name: '', code: '' });
    setAdding(null);
  });
  const removeProgram = async (p: Program) => {
    if (await confirm('Delete program', `Delete ${p.name}?`, 'Delete')) run(() => api.del(`/programs/${p.id}`));
  };
  const removeCollege = async (c: College) => {
    if (await confirm('Delete college', `Delete ${c.name} and its programs?`, 'Delete')) run(() => api.del(`/colleges/${c.id}`));
  };

  return (
    <Screen>
      <ErrorText text={error || colleges.error} />
      <Card>
        <Field label="New college" value={newCollege} onChangeText={setNewCollege} placeholder="e.g. College of Science" />
        <Button title="Add college" small onPress={addCollege} disabled={!newCollege.trim()} />
      </Card>
      {colleges.data?.map((c) => (
        <Card key={c.id}>
          <View style={styles.rowBetween}>
            <Text style={[styles.title, { flex: 1 }]}>{c.name}</Text>
            <Button title="Delete" small variant="ghost" onPress={() => removeCollege(c)} />
          </View>
          {(programs.data || []).filter((p) => p.college_id === c.id).map((p) => (
            <View key={p.id} style={[styles.rowBetween, { paddingVertical: 4 }]}>
              <Text style={{ flex: 1, color: colors.text }}><Text style={{ fontWeight: '700' }}>{p.code}</Text>  {p.name}</Text>
              <Text style={styles.hint}>{p.student_count} students</Text>
              <Button title="x" small variant="ghost" onPress={() => removeProgram(p)} />
            </View>
          ))}
          {adding === c.id ? (
            <View style={{ marginTop: 10 }}>
              <Field label="Program name" value={prog.name} onChangeText={(v) => setProg({ ...prog, name: v })} />
              <Field label="Code (used in Excel uploads)" value={prog.code} onChangeText={(v) => setProg({ ...prog, code: v })} autoCapitalize="characters" />
              <Button title="Save program" small onPress={() => addProgram(c.id)} disabled={!prog.name || !prog.code} />
            </View>
          ) : (
            <Button title="+ Add program" small variant="secondary" onPress={() => { setAdding(c.id); setProg({ name: '', code: '' }); }} />
          )}
        </Card>
      ))}
    </Screen>
  );
}

export function ChangePasswordScreen({ navigation }: any) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/me/password', { current_password: cur, new_password: next });
      notify('Password changed');
      navigation.goBack();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <ErrorText text={error} />
      <Field label="Current password" value={cur} onChangeText={setCur} secureTextEntry />
      <Field label="New password" value={next} onChangeText={setNext} secureTextEntry hint="At least 8 characters" />
      <Button title="Change password" onPress={save} loading={busy} disabled={!cur || next.length < 8} />
    </Screen>
  );
}
