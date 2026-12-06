import React, { useLayoutEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { api, AuditEntry, College, Program, Role, User } from '../api';
import { useAuth } from '../auth';
import {
  Avatar, Badge, Button, Card, Choice, Empty, ErrorText, Field, Icon, IconName, ListItem, Notice, ProfileHeader, Row, Screen,
  SearchBar, SectionTitle, Text, colors, confirm, formatDateTime, notify, programLabel, styles, useLoad, Pressable
} from '../ui';

const ROLE_LABEL: Record<Role, string> = { admin: 'Academic Advising Unit', chairman: 'College Chairperson', assistant: 'Assistant Chairperson', faculty: 'Faculty Advisor' };
const ADD_LABEL: Record<Role, string> = { admin: 'Add Advising Unit account', chairman: 'Add College Chairperson', assistant: 'Add Assistant Chairperson', faculty: 'Add faculty member' };

type MenuItem = { title: string; sub?: string; icon: IconName; onPress: () => void; tone?: string };

/** Grouped settings-style menu: one card, rows separated by thin lines. */
function Menu({ items }: { items: MenuItem[] }) {
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      {items.map((it, i) => (
        <Pressable key={it.title} onPress={it.onPress}
          style={({ pressed }) => [{
            flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14,
            borderTopWidth: i ? 1 : 0, borderTopColor: colors.border,
          }, pressed && { backgroundColor: '#F7F8FA' }]}>
          <View style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: it.tone ? colors.dangerLight : colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={it.icon} size={18} color={it.tone || colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, it.tone ? { color: it.tone } : null]}>{it.title}</Text>
            {it.sub ? <Text style={[styles.sub, { marginTop: 1 }]} numberOfLines={2}>{it.sub}</Text> : null}
          </View>
          {!it.tone ? <Icon name="chevron-forward" size={18} color={colors.borderStrong} /> : null}
        </Pressable>
      ))}
    </Card>
  );
}

export function MoreScreen({ navigation }: any) {
  const { user, signOut } = useAuth();
  const go = (screen: string, params?: object) => () => navigation.navigate(screen, params);
  const regs = useLoad(() => user && user.role !== 'faculty' ? api.get<unknown[]>('/registrations') : Promise.resolve([]), [user?.role]);
  const waiting = regs.data?.length || 0;
  const regSub = waiting ? `${waiting} waiting for your approval` : 'Faculty who signed up themselves';
  const resets = useLoad(() => user && user.role !== 'faculty' ? api.get<unknown[]>('/password-requests') : Promise.resolve([]), [user?.role]);
  const resetCount = resets.data?.length || 0;
  const resetItem = { title: 'Password reset requests', sub: resetCount ? `${resetCount} waiting` : 'People who forgot their password', icon: 'key-outline' as const, onPress: go('PasswordRequests') };
  const signOutNow = async () => { if (await confirm('Sign out', 'Sign out of this device?', 'Sign out')) signOut(); };
  return (
    <Screen>
      {user ? (
        <Card>
          <ProfileHeader name={user.name} lines={[ROLE_LABEL[user.role] !== user.name ? ROLE_LABEL[user.role] : null, user.program_name || user.college_name, user.email]} />
        </Card>
      ) : null}

      {user?.role === 'admin' ? (
        <>
          <SectionTitle>Reports</SectionTitle>
          <Menu items={[
            { title: 'Advising progress', sub: 'Completed and left, by college, program and faculty', icon: 'stats-chart', onPress: go('CollegeStatus') },
          ]} />
          <SectionTitle>Administration</SectionTitle>
          <Menu items={[
            { title: 'Colleges and programs', sub: 'Set up colleges and their programs', icon: 'business', onPress: go('Colleges') },
            { title: 'College Chairpersons', sub: 'One per college', icon: 'ribbon-outline', onPress: go('Users', { role: 'chairman' }) },
            { title: 'Assistant Chairpersons', sub: 'One per program', icon: 'person-circle', onPress: go('Users', { role: 'assistant' }) },
            { title: 'Faculty', sub: 'Advisors and course teachers', icon: 'people', onPress: go('Users', { role: 'faculty' }) },
            { title: 'Faculty registrations', sub: regSub, icon: 'person-add-outline', onPress: go('Registrations') },
            resetItem,
            { title: 'Academic Advising Unit', sub: 'Accounts with university-wide access', icon: 'shield-checkmark', onPress: go('Users', { role: 'admin' }) },
          ]} />
          <SectionTitle>Security</SectionTitle>
          <Menu items={[
            { title: 'Activity log', sub: 'Sign-ins and access to student records', icon: 'document-lock', onPress: go('Audit') },
          ]} />
        </>
      ) : null}
      {user?.role === 'chairman' ? (
        <>
          <SectionTitle>Reports</SectionTitle>
          <Menu items={[
            { title: 'Advising progress', sub: 'Completed and left, by program and faculty', icon: 'stats-chart', onPress: go('ProgressTab') },
          ]} />
          <SectionTitle>{user.college_name || 'Your college'}</SectionTitle>
          <Menu items={[
            { title: 'Programs', sub: 'Programs in your college', icon: 'business', onPress: go('Colleges') },
            { title: 'Assistant Chairpersons', sub: 'One per program', icon: 'person-circle', onPress: go('Users', { role: 'assistant' }) },
            { title: 'Faculty', sub: 'Advisors and course teachers, by program', icon: 'people', onPress: go('Users', { role: 'faculty' }) },
            { title: 'Faculty registrations', sub: regSub, icon: 'person-add-outline', onPress: go('Registrations') },
            resetItem,
          ]} />
        </>
      ) : null}
      {user?.role === 'assistant' ? (
        <>
          <SectionTitle>Reports</SectionTitle>
          <Menu items={[
            { title: 'Status by faculty advisor', sub: `Progress of advisors in ${user.program_name || 'your program'}`, icon: 'stats-chart', onPress: go('AdvisorStatus') },
          ]} />
          <SectionTitle>Your college</SectionTitle>
          <Menu items={[
            { title: 'Faculty', sub: `Faculty members in ${user.college_name || 'your college'}`, icon: 'people', onPress: go('Users', { role: 'faculty' }) },
            { title: 'Faculty registrations', sub: regSub, icon: 'person-add-outline', onPress: go('Registrations') },
            resetItem,

          ]} />
        </>
      ) : null}
      {user?.role === 'faculty' ? (
        <>
          <SectionTitle>Students</SectionTitle>
          <Menu items={[
            { title: 'Upload my advisees', sub: 'Import the students you counsel from Excel', icon: 'cloud-upload', onPress: go('UploadStudents') },
          ]} />
        </>
      ) : null}

      <SectionTitle>Account</SectionTitle>
      <Menu items={[
        { title: 'Change password', icon: 'key', onPress: go('ChangePassword') },
        { title: 'Sign out', icon: 'log-out-outline', onPress: signOutNow, tone: colors.danger },
      ]} />
    </Screen>
  );
}

const NO_PROGRAM = 'No program yet';
/** Faculty listed under each program of the college; accounts without a program first, so they get one. */
function groupByProgram(rows: User[], group: boolean): [string, User[]][] {
  if (!group) return [['', rows]];
  const map = new Map<string, User[]>();
  for (const u of rows) {
    const key = u.program_name || NO_PROGRAM;
    map.set(key, [...(map.get(key) || []), u]);
  }
  return [...map].sort(([a], [b]) => (a === NO_PROGRAM ? -1 : b === NO_PROGRAM ? 1 : a.localeCompare(b)));
}

export function UsersScreen({ route, navigation }: any) {
  const role: Role = route.params?.role || 'faculty';
  const [q, setQ] = useState('');
  const list = useLoad(() => api.get<User[]>(`/users?role=${role}`), [role]);
  const rows = (list.data || []).filter((u) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Screen>
      <Button title={ADD_LABEL[role]} icon="person-add-outline" onPress={() => navigation.navigate('UserForm', { role })} />
      <View style={{ height: 12 }} />
      {(list.data?.length || 0) > 6 ? <SearchBar value={q} onChangeText={setQ} placeholder="Search by name or email" /> : null}
      <ErrorText text={list.error} />
      {list.data?.length === 0 ? <Empty icon="people-outline" text="No accounts yet." /> : null}
      {groupByProgram(rows, role === 'faculty').map(([heading, group]) => (
        <React.Fragment key={heading || 'all'}>
          {heading ? <SectionTitle>{heading}</SectionTitle> : null}
          {heading === NO_PROGRAM ? (
            <Text style={[styles.hint, { marginTop: -4, marginBottom: 8 }]}>Open each one and choose their program.</Text>
          ) : null}
          {group.map((u) => (
        <ListItem key={u.id} onPress={() => navigation.navigate('UserForm', { role, user: u })}
          left={<Avatar name={u.name} tone={u.active ? 'primary' : 'muted'} />}
          title={u.name}
          subtitle={u.email}
          meta={[role === 'faculty' ? null : u.program_name, u.college_name, role === 'faculty' ? `${u.student_count} advisee${u.student_count === 1 ? '' : 's'}` : null].filter(Boolean).join('  ·  ')}
          right={!u.active ? <Badge value="cancelled" label="Inactive" /> : undefined} />
          ))}
        </React.Fragment>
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
  const lead = me?.role === 'admin' || me?.role === 'chairman';
  const colleges = useLoad(() => (me?.role === 'admin' ? api.get<College[]>('/colleges') : Promise.resolve([])));
  const programs = useLoad(() => (lead ? api.get<Program[]>('/programs') : Promise.resolve([])));
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await api.put(`/users/${existing.id}`, {
          name: f.name, phone: f.phone, active, password: f.password || undefined,
          program_id: role === 'faculty' && programId !== (existing.program_id ?? null) ? programId : undefined,
        });
      } else {
        await api.post('/users', { ...f, role, college_id: collegeId, program_id: programId });
        notify('Account created', `Give ${f.name} the email and temporary password privately, not in a group chat. They will choose their own password at first sign-in.`);
      }
      navigation.goBack();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const canDelete = !!existing && existing.role === 'assistant' && lead;
  const remove = async () => {
    if (!existing) return;
    const ok = await confirm('Delete Assistant Chairperson',
      `Delete the account of ${existing.name} <${existing.email}>? They will no longer be able to sign in. This cannot be undone. `
      + 'The activity log keeps their name on what they did.', 'Delete');
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await api.del(`/users/${existing.id}`);
      navigation.goBack();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const programOptions = (programs.data || [])
    .filter((p) => !collegeId || p.college_id === collegeId)
    .filter((p) => me?.role !== 'chairman' || p.college_id === me.college_id)
    .map((p) => ({ value: p.id, label: programLabel(p.code, p.name) }));

  return (
    <Screen>
      {existing ? (
        <Card><ProfileHeader name={existing.name} lines={[ROLE_LABEL[existing.role], existing.program_name || existing.college_name]} /></Card>
      ) : (
        <Notice tone="info" title={ROLE_LABEL[role]}>
          {role === 'assistant' ? 'Sees the students, concerns and advisors of one program.'
            : role === 'faculty' ? 'Advises their own students and raises concerns about students in their courses.'
              : role === 'chairman' ? 'Follows advising progress in one college and manages its programs, Assistant Chairpersons and faculty. Sees no student records.'
                : 'Sets up colleges and their College Chairpersons, and follows advising progress across the university. Sees no student records.'}
        </Notice>
      )}
      <ErrorText text={error} />
      <Field label="Full name" value={f.name} onChangeText={set('name')} placeholder="e.g. Dr. Sara Ahmed" />
      <Field label="University email" value={f.email} onChangeText={set('email')} editable={!existing} autoCapitalize="none" keyboardType="email-address"
        placeholder="name@university.edu" />
      <Field label="Phone (optional)" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label={existing ? 'Reset password (leave empty to keep)' : 'Temporary password'} value={f.password}
        onChangeText={set('password')} secureTextEntry
        hint="At least 8 characters with letters and numbers. They will be asked to choose their own password at first sign-in." />

      {!existing && me?.role === 'admin' && role !== 'admin' ? (
        <>
          <Choice label="College" options={(colleges.data || []).map((c) => ({ value: c.id, label: c.name }))}
            value={collegeId} onChange={(v) => { setCollegeId(v); setProgramId(null); }} />
          {role === 'assistant' || role === 'faculty' ? (
            collegeId ? <Choice label="Program" options={programOptions} value={programId} onChange={setProgramId} />
              : <Text style={[styles.hint, { marginTop: -8, marginBottom: 16 }]}>Choose a college to see its programs.</Text>
          ) : null}
        </>
      ) : null}
      {!existing && me?.role === 'chairman' && (role === 'assistant' || role === 'faculty') ? (
        <Choice label="Program" options={programOptions} value={programId} onChange={setProgramId} />
      ) : null}
      {existing && role === 'faculty' && lead ? (
        <Choice label="Program" options={programOptions} value={programId} onChange={setProgramId} />
      ) : null}
      {!existing && me?.role === 'assistant' && role === 'faculty' ? (
        <Text style={[styles.hint, { marginBottom: 16 }]}>They will be added to {me.program_name || 'your program'}.</Text>
      ) : null}
      {existing ? (
        <Card style={[styles.rowBetween, { marginVertical: 8 }] as any}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Account active</Text>
            <Text style={styles.sub}>Turning this off signs them out everywhere.</Text>
          </View>
          <Switch value={active} onValueChange={setActive} trackColor={{ true: colors.primary, false: colors.borderStrong }} />
        </Card>
      ) : null}
      <Button title={existing ? 'Save changes' : 'Create account'} icon="checkmark" onPress={save} loading={busy}
        disabled={!f.name || !f.email || (!existing && !f.password)
          || (role === 'faculty' && lead && !programId) || (!existing && role === 'assistant' && !programId)} style={{ marginTop: 8 }} />
      {canDelete ? (
        <Button title="Delete account" icon="trash-outline" variant="danger" onPress={remove} disabled={busy} style={{ marginTop: 12 }} />
      ) : null}
    </Screen>
  );
}

export function CollegesScreen({ navigation }: any) {
  // A college chairman sees and manages only their own college's programs.
  const { user } = useAuth();
  const own = user?.role === 'chairman' ? user.college_id : null;
  useLayoutEffect(() => { if (own) navigation.setOptions({ title: 'Programs' }); }, [navigation, own]);
  const colleges = useLoad(() => api.get<College[]>('/colleges').then((all) => (own ? all.filter((c) => c.id === own) : all)), [own]);
  const programs = useLoad(() => api.get<Program[]>('/programs'));
  const [newCollege, setNewCollege] = useState('');
  const [adding, setAdding] = useState<number | null>(null);
  const [prog, setProg] = useState({ name: '', code: '', aliases: '' });
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = () => { colleges.reload(); programs.reload(); };

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); reload(); } catch (e: any) { setError(e.message); }
  };
  const addCollege = () => run(async () => { await api.post('/colleges', { name: newCollege }); setNewCollege(''); });
  const addProgram = (collegeId: number) => run(async () => {
    await api.post('/programs', { ...prog, college_id: collegeId });
    setProg({ name: '', code: '', aliases: '' });
    setAdding(null);
  });
  const saveProgram = (id: number) => run(async () => {
    await api.put(`/programs/${id}`, prog);
    setEditing(null);
  });
  const startEdit = (p: Program) => { setAdding(null); setEditing(p.id); setProg({ name: p.name, code: p.code, aliases: p.aliases || '' }); };
  const programFields = (
    <>
      <Field label="Program name" value={prog.name} onChangeText={(v) => setProg({ ...prog, name: v })} placeholder="e.g. Health Information Management and Technology" />
      <Field label="Program code" value={prog.code} onChangeText={(v) => setProg({ ...prog, code: v })} autoCapitalize="characters"
        placeholder="e.g. HIMT" hint="Used in the Program column of Excel uploads." />
      <Field label="Other names (optional)" value={prog.aliases} onChangeText={(v) => setProg({ ...prog, aliases: v })}
        placeholder="e.g. Health Informatics, Bachelor of Health Informatics"
        hint="How the university's student lists may write this Major or Department, separated by commas. A longer title that contains one also matches." />
    </>
  );
  // A refused delete is reported in a dialog: the error line at the top may be scrolled out of view.
  const remove = async (path: string) => {
    try { await api.del(path); reload(); } catch (e: any) { notify('Could not delete', e.message); }
  };
  const removeProgram = async (p: Program) => {
    if (await confirm('Delete program', `Delete ${p.name}?`, 'Delete')) remove(`/programs/${p.id}`);
  };
  const removeCollege = async (c: College) => {
    if (await confirm('Delete college', `Delete ${c.name} and its programs?`, 'Delete')) remove(`/colleges/${c.id}`);
  };

  return (
    <Screen>
      <ErrorText text={error || colleges.error} />
      {!own ? (
        <Card>
          <Text style={[styles.title, { marginBottom: 12 }]}>Add a college</Text>
          <Field label="College name" value={newCollege} onChangeText={setNewCollege} placeholder="e.g. College of Science" />
          <Button title="Add college" icon="add" variant="secondary" onPress={addCollege} disabled={!newCollege.trim()} />
        </Card>
      ) : null}
      {colleges.data?.map((c) => {
        const progs = (programs.data || []).filter((p) => p.college_id === c.id);
        return (
          <Card key={c.id}>
            <View style={styles.rowBetween}>
              <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="business" size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{c.name}</Text>
                <Text style={[styles.sub, { marginTop: 1 }]}>{progs.length} program{progs.length === 1 ? '' : 's'}</Text>
              </View>
              {!own ? (
                <Pressable onPress={() => removeCollege(c)} hitSlop={8} accessibilityLabel={`Delete ${c.name}`}>
                  <Icon name="trash-outline" size={19} color={colors.subtle} />
                </Pressable>
              ) : null}
            </View>
            <View style={{ marginTop: 10 }}>
              {progs.map((p) => editing === p.id ? (
                <View key={p.id} style={{ paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                  {programFields}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button title="Cancel" variant="ghost" onPress={() => setEditing(null)} style={{ flex: 1 }} />
                    <Button title="Save changes" icon="checkmark" onPress={() => saveProgram(p.id)} disabled={!prog.name || !prog.code} style={{ flex: 1 }} />
                  </View>
                </View>
              ) : (
                <Pressable key={p.id} onPress={() => startEdit(p)} accessibilityLabel={`Edit ${p.name}`}
                  style={({ pressed }) => [styles.rowBetween, { paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }, pressed && styles.pressed]}>
                  <View style={{ backgroundColor: colors.primaryLight, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, minWidth: 44, alignItems: 'center' }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primary }}>{p.code}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5 }}>{p.name}</Text>
                    <Text style={[styles.meta, { marginTop: 1 }]} numberOfLines={2}>
                      {p.aliases ? `Also: ${p.aliases}` : 'Tap to add the names student lists use'}
                    </Text>
                  </View>
                  <Text style={styles.meta}>{p.student_count} students</Text>
                  <Pressable onPress={() => removeProgram(p)} hitSlop={8} accessibilityLabel={`Delete ${p.name}`}>
                    <Icon name="close-circle-outline" size={19} color={colors.subtle} />
                  </Pressable>
                </Pressable>
              ))}
            </View>
            {adding === c.id ? (
              <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                {programFields}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title="Cancel" variant="ghost" onPress={() => setAdding(null)} style={{ flex: 1 }} />
                  <Button title="Save program" icon="checkmark" onPress={() => addProgram(c.id)} disabled={!prog.name || !prog.code} style={{ flex: 1 }} />
                </View>
              </View>
            ) : (
              <Button title="Add program" icon="add" small variant="secondary" style={{ alignSelf: 'flex-start', marginTop: 8 }}
                onPress={() => { setEditing(null); setAdding(c.id); setProg({ name: '', code: '', aliases: '' }); }} />
            )}
          </Card>
        );
      })}
    </Screen>
  );
}

export function ChangePasswordScreen({ navigation, route }: any) {
  const { user, setSession, signOut } = useAuth();
  const forced = !!route?.params?.forced || !!user?.must_change_password;
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = !!again && next !== again;
  const rules = [
    { ok: next.length >= 8, text: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(next) && /\d/.test(next), text: 'Letters and numbers' },
  ];
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ token: string; user: User }>('/me/password', { current_password: cur, new_password: next });
      await setSession(r.token, r.user);
      notify('Password changed', 'You have been signed out on your other devices.');
      if (!forced) navigation.goBack();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Screen>
      {forced ? (
        <Notice tone="warn" title="Choose your own password">
          Your account has a temporary password. Set a new one to protect student records before you continue.
        </Notice>
      ) : null}
      <ErrorText text={error} />
      <Field label={forced ? 'Temporary password' : 'Current password'} value={cur} onChangeText={setCur} secureTextEntry autoComplete="current-password" />
      <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
      <View style={{ gap: 6, marginTop: -6, marginBottom: 16 }}>
        {rules.map((r) => (
          <View key={r.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={r.ok ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={r.ok ? colors.ok : colors.subtle} />
            <Text style={{ fontSize: 13, color: r.ok ? colors.ok : colors.muted }}>{r.text}</Text>
          </View>
        ))}
        <Text style={styles.meta}>Do not reuse a password from another site.</Text>
      </View>
      <Field label="Confirm new password" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password"
        hint={mismatch ? 'The two passwords do not match.' : undefined} />
      <Button title="Change password" icon="key-outline" onPress={save} loading={busy} disabled={!cur || next.length < 8 || next !== again} />
      {forced ? <Button title="Sign out" variant="ghost" onPress={signOut} /> : null}
    </Screen>
  );
}

const ACTION: Record<string, [string, IconName]> = {
  login: ['Signed in', 'log-in-outline'], login_failed: ['Wrong password', 'warning-outline'], login_blocked: ['Sign-in blocked (locked)', 'lock-closed-outline'],
  password_changed: ['Changed own password', 'key-outline'], password_reset: ['Reset a password', 'key-outline'],
  user_created: ['Created an account', 'person-add-outline'], user_deactivated: ['Deactivated an account', 'person-remove-outline'],
  user_reactivated: ['Reactivated an account', 'person-outline'], student_viewed: ['Opened a student record', 'eye-outline'],
  student_created: ['Added a student', 'person-add-outline'], student_updated: ['Edited a student', 'create-outline'],
  student_reassigned: ['Changed an advisor', 'swap-horizontal-outline'], student_deleted: ['Deleted a student', 'trash-outline'],
  advisees_uploaded: ['Uploaded advisees', 'cloud-upload-outline'], concern_viewed: ['Opened a concern', 'eye-outline'],
  concern_raised: ['Raised a concern', 'flag-outline'], concerns_raised_bulk: ['Raised concerns for a course', 'flag-outline'],
  concern_updated: ['Updated a concern', 'create-outline'], call_logged: ['Logged a call', 'call-outline'],
  appointment_viewed: ['Opened an appointment', 'eye-outline'], appointment_booked: ['Booked an appointment', 'calendar-outline'],
  appointment_updated: ['Updated an appointment', 'calendar-outline'], course_roster_uploaded: ['Uploaded a course list', 'cloud-upload-outline'],
};
const WARN_ACTIONS = new Set(['login_failed', 'login_blocked', 'student_deleted', 'user_deactivated', 'password_reset']);
const ROLE_SHORT: Record<string, string> = { admin: 'Advising Unit', chairman: 'College Chairperson', assistant: 'Assistant Chairperson', faculty: 'Faculty' };

/** Chairman: who signed in, opened or changed student records. */
export function AuditScreen() {
  const [q, setQ] = useState('');
  const log = useLoad(() => api.get<AuditEntry[]>(`/audit?limit=200${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`), [q]);
  return (
    <Screen>
      <SearchBar value={q} onChangeText={setQ} placeholder="Search name, student ID, email or action" />
      <ErrorText text={log.error} />
      {log.data?.length === 0 ? <Empty icon="document-text-outline" text="No activity found." /> : null}
      {log.data?.length ? (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {log.data.map((e, i) => {
            const warn = WARN_ACTIONS.has(e.action);
            const [label, icon] = ACTION[e.action] || [e.action, 'ellipse-outline'];
            return (
              <View key={e.id} style={{ flexDirection: 'row', gap: 12, padding: 14, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: warn ? colors.dangerLight : colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={icon} size={16} color={warn ? colors.danger : colors.primary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={[styles.rowBetween, { alignItems: 'flex-start' }]}>
                    <Text style={{ fontWeight: '600', fontSize: 14, color: warn ? colors.danger : colors.text, flex: 1 }}>{label}</Text>
                    <Text style={styles.meta}>{formatDateTime(e.at)}</Text>
                  </View>
                  <Text style={[styles.sub, { marginTop: 2 }]} numberOfLines={2}>
                    {e.user_name || 'Unknown user'}{e.role ? `  ·  ${ROLE_SHORT[e.role] || e.role}` : ''}{e.detail ? `  ·  ${e.detail}` : ''}
                  </Text>
                  {e.ip ? <Text style={styles.meta}>From {e.ip}</Text> : null}
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}
    </Screen>
  );
}
