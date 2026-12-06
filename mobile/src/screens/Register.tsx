import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { api, User } from '../api';
import {
  Button, Card, Choice, Empty, ErrorText, Field, Icon, Loading, Notice, Text, colors, confirm, font, formatDate, notify,
  programLabel, styles, useLoad, Avatar,
} from '../ui';

interface PublicProgram { id: number; code: string; name: string; college_id: number; college_name: string }

/** A faculty member signs up for their program; they can sign in once their chairman or assistant chairman approves. */
export function RegisterScreen({ navigation }: any) {
  const programs = useLoad(() => api.get<PublicProgram[]>('/public/programs'));
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [collegeId, setCollegeId] = useState<number | null>(null);
  const [programId, setProgramId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const colleges = useMemo(() => {
    const seen = new Map<number, string>();
    for (const p of programs.data || []) seen.set(p.college_id, p.college_name);
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [programs.data]);
  const inCollege = (programs.data || []).filter((p) => p.college_id === collegeId);

  const submit = async () => {
    setError(null);
    if (f.password !== f.confirm) return setError('The two passwords do not match');
    if (!programId) return setError('Choose your program');
    setBusy(true);
    try {
      const r = await api.post<{ message: string }>('/public/register', {
        name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim() || undefined, password: f.password, program_id: programId,
      });
      setDone(r.message);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const ready = f.name.trim() && f.email.trim() && f.password && f.confirm && programId;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.primary }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }} keyboardShouldPersistTaps="handled">
        <View style={{ maxWidth: 520, width: '100%', alignSelf: 'center' }}>
          <Text style={{ color: '#C7D3E3', fontSize: 12, fontWeight: '600', letterSpacing: 1.6, textTransform: 'uppercase', textAlign: 'center' }}>
            Academic Counselling
          </Text>
          <Text style={{ color: '#fff', fontSize: 26, fontFamily: font.serif, marginTop: 6, marginBottom: 20, textAlign: 'center' }}>
            Faculty registration
          </Text>
          <View style={[styles.card, { padding: 24, borderRadius: 16, borderWidth: 0 }]}>
            {done ? (
              <>
                <View style={{ alignItems: 'center', marginBottom: 12 }}>
                  <Icon name="checkmark-circle" size={44} color={colors.ok} />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '600', textAlign: 'center' }}>Registration sent</Text>
                <Text style={[styles.sub, { textAlign: 'center', marginTop: 6, marginBottom: 18 }]}>{done}</Text>
                <Button title="Back to sign in" onPress={() => navigation.goBack()} />
              </>
            ) : !programs.data ? (
              programs.error ? <ErrorText text={programs.error} /> : <Loading />
            ) : (
              <>
                <Text style={[styles.sub, { marginBottom: 16 }]}>
                  For faculty members. Your College Chairperson or your program's Assistant Chairperson approves the account before you can sign in.
                </Text>
                <ErrorText text={error} />
                <Field label="Full name" value={f.name} onChangeText={set('name')} placeholder="Dr. First Last" autoComplete="name" />
                <Field label="University email" value={f.email} onChangeText={set('email')} autoCapitalize="none" autoComplete="email"
                  keyboardType="email-address" placeholder="name@university.edu" />
                <Field label="Mobile (optional)" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="+9665..." />
                <Choice label="College" options={colleges} value={collegeId} onChange={(v) => { setCollegeId(v); setProgramId(null); }} />
                {collegeId ? (
                  <Choice label="Program" options={inCollege.map((p) => ({ value: p.id, label: programLabel(p.code, p.name) }))}
                    value={programId} onChange={setProgramId} />
                ) : null}
                <Field label="Password" value={f.password} onChangeText={set('password')} secureTextEntry autoComplete="new-password"
                  hint="At least 8 characters, with letters and numbers" />
                <Field label="Confirm password" value={f.confirm} onChangeText={set('confirm')} secureTextEntry autoComplete="new-password"
                  onSubmitEditing={submit} />
                <Button title="Register" onPress={submit} loading={busy} disabled={!ready} />
                <Button title="Back to sign in" variant="ghost" onPress={() => navigation.goBack()} style={{ marginTop: 8 }} />
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Faculty who registered themselves, waiting for the chairman, assistant chairman or Advising Unit to approve. */
export function RegistrationsScreen() {
  const load = useLoad(() => api.get<(User & { created_at: string })[]>('/registrations'));
  const [busy, setBusy] = useState<number | null>(null);
  const act = async (u: User, action: 'approve' | 'decline') => {
    if (action === 'decline' && !(await confirm('Decline registration', `Decline ${u.name} (${u.email})? The request is removed; they can register again.`, 'Decline'))) return;
    setBusy(u.id);
    try {
      await api.post(`/registrations/${u.id}/${action}`);
      notify(action === 'approve' ? 'Approved' : 'Declined', action === 'approve' ? `${u.name} can now sign in as faculty.` : undefined);
      load.reload();
    } catch (e: any) {
      notify('Could not update', e.message);
    } finally {
      setBusy(null);
    }
  };
  if (!load.data) return load.error ? <View style={{ padding: 16 }}><ErrorText text={load.error} /></View> : <Loading />;
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={styles.screenContent}>
      <Notice title="Check before approving">
        Approve only people you know are faculty in this program. Once approved they can sign in, add advisees and raise concerns.
      </Notice>
      {load.data.length === 0 ? <Empty text="No registrations waiting." icon="person-add-outline" /> : null}
      {load.data.map((u) => (
        <Card key={u.id}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Avatar name={u.name} />
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{u.name}</Text>
              <Text style={styles.sub}>{[u.email, u.phone].filter(Boolean).join('  ·  ')}</Text>
              <Text style={[styles.sub, { marginTop: 2 }]}>
                {[u.program_name, u.college_name, `registered ${formatDate(u.created_at)}`].filter(Boolean).join('  ·  ')}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <Button small icon="checkmark" title="Approve" loading={busy === u.id} onPress={() => act(u, 'approve')} />
            <Button small variant="danger" title="Decline" disabled={busy === u.id} onPress={() => act(u, 'decline')} />
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

/** "Forgot password?": asks the person's chairman or Assistant Chairperson to reset it. */
export function ForgotPasswordScreen({ navigation }: any) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const submit = async () => {
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ message: string }>('/public/forgot-password', { email: email.trim() });
      setDone(r.message);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.primary }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }} keyboardShouldPersistTaps="handled">
        <View style={{ maxWidth: 440, width: '100%', alignSelf: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 26, fontFamily: font.serif, marginBottom: 20, textAlign: 'center' }}>Forgot password</Text>
          <View style={[styles.card, { padding: 24, borderRadius: 16, borderWidth: 0 }]}>
            {done ? (
              <>
                <View style={{ alignItems: 'center', marginBottom: 12 }}>
                  <Icon name="mail-unread-outline" size={40} color={colors.primary} />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '600', textAlign: 'center' }}>Request sent</Text>
                <Text style={[styles.sub, { textAlign: 'center', marginTop: 6, marginBottom: 18 }]}>{done}</Text>
                <Button title="Back to sign in" onPress={() => navigation.goBack()} />
              </>
            ) : (
              <>
                <Text style={[styles.sub, { marginBottom: 16 }]}>
                  Enter your university email. Your College Chairperson or Assistant Chairperson will be asked to reset your password
                  and give you a temporary one. The Academic Advising Unit handles requests from College Chairpersons.
                </Text>
                <ErrorText text={error} />
                <Field label="University email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email"
                  keyboardType="email-address" placeholder="name@university.edu" onSubmitEditing={submit} />
                <Button title="Ask for a password reset" onPress={submit} loading={busy} disabled={!email.trim()} />
                <Button title="Back to sign in" variant="ghost" onPress={() => navigation.goBack()} style={{ marginTop: 8 }} />
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** People who asked for a password reset, for whoever may reset it. */
export function PasswordRequestsScreen({ navigation }: any) {
  const load = useLoad(() => api.get<(User & { reset_requested_at: string })[]>('/password-requests'));
  const dismiss = async (u: User) => {
    if (!(await confirm('Dismiss request', `Dismiss ${u.name}'s request without resetting the password?`, 'Dismiss'))) return;
    try {
      await api.post(`/password-requests/${u.id}/dismiss`);
      load.reload();
    } catch (e: any) {
      notify('Could not dismiss', e.message);
    }
  };
  if (!load.data) return load.error ? <View style={{ padding: 16 }}><ErrorText text={load.error} /></View> : <Loading />;
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={styles.screenContent}>
      <Notice title="Check it is really them">
        Confirm the request with the person (by phone or in person) before resetting. Give them the temporary password privately;
        they choose their own when they sign in.
      </Notice>
      {load.data.length === 0 ? <Empty text="No password reset requests." icon="key-outline" /> : null}
      {load.data.map((u) => (
        <Card key={u.id}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Avatar name={u.name} />
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{u.name}</Text>
              <Text style={styles.sub}>{[u.email, u.phone].filter(Boolean).join('  ·  ')}</Text>
              <Text style={[styles.sub, { marginTop: 2 }]}>
                {[ROLE_NAMES[u.role], u.program_name || u.college_name, `asked ${formatDate(u.reset_requested_at)}`].filter(Boolean).join('  ·  ')}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <Button small icon="key-outline" title="Reset password" onPress={() => navigation.navigate('UserForm', { role: u.role, user: u })} />
            <Button small variant="secondary" title="Dismiss" onPress={() => dismiss(u)} />
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

const ROLE_NAMES: Record<string, string> = {
  admin: 'Academic Advising Unit', chairman: 'College Chairperson', assistant: 'Assistant Chairperson', faculty: 'Faculty',
};
