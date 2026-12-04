import React, { useState } from 'react';
import { RefreshControl, SectionList, Switch, Text, View } from 'react-native';
import { api, Appointment, ApptStatus } from '../api';
import { useAuth } from '../auth';
import { ContactButtons } from '../components';
import {
  Badge, Button, Card, Choice, Empty, ErrorText, Field, Loading, Row, Screen, colors, formatDateTime, humanize, notify,
  styles, useLoad,
} from '../ui';

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

export function AppointmentsScreen({ navigation }: any) {
  const { user } = useAuth();
  const [view, setView] = useState<'upcoming' | 'past'>('upcoming');
  const list = useLoad(
    () => api.get<Appointment[]>(view === 'upcoming' ? '/appointments?upcoming=1' : '/appointments'),
    [view],
  );
  const rows = (list.data || []).filter((a) => view === 'upcoming' || a.status !== 'scheduled');
  const sections: { title: string; data: Appointment[] }[] = [];
  for (const a of rows) {
    const t = dayLabel(a.scheduled_at);
    if (sections[sections.length - 1]?.title !== t) sections.push({ title: t, data: [] });
    sections[sections.length - 1].data.push(a);
  }

  return (
    <View style={styles.screen}>
      <View style={{ padding: 12, paddingBottom: 0 }}>
        <Choice options={[{ value: 'upcoming', label: 'Scheduled' }, { value: 'past', label: 'History' }]} value={view} onChange={setView} />
      </View>
      <ErrorText text={list.error} />
      <SectionList
        sections={sections}
        keyExtractor={(a) => String(a.id)}
        contentContainerStyle={{ padding: 12, paddingTop: 0 }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : <Empty text={view === 'upcoming' ? 'No appointments scheduled.' : 'No past appointments.'} />}
        renderSectionHeader={({ section }) => <Text style={[styles.section, { marginTop: 10, marginBottom: 6 }]}>{section.title}</Text>}
        renderItem={({ item: a }) => {
          const overdue = a.status === 'scheduled' && new Date(a.scheduled_at) < new Date();
          return (
            <Card onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}>
              <View style={styles.rowBetween}>
                <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{a.student_name}</Text>
                <Text style={{ color: overdue ? colors.danger : colors.primary, fontWeight: '700' }}>
                  {new Date(a.scheduled_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </Text>
              </View>
              <Text style={styles.sub} numberOfLines={1}>
                {humanize(a.mode)}{a.location ? ` - ${a.location}` : ''}{user?.role !== 'faculty' && a.faculty_name ? ` - ${a.faculty_name}` : ''}
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                {a.status !== 'scheduled' ? <Badge value={a.status} /> : overdue ? <Badge value="open" label="Needs update" /> : null}
              </View>
            </Card>
          );
        }}
      />
    </View>
  );
}

const RESULTS: { value: Exclude<ApptStatus, 'scheduled'>; label: string }[] = [
  { value: 'completed', label: 'Counselled' },
  { value: 'no_show', label: 'Student did not come' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function AppointmentDetailScreen({ route, navigation }: any) {
  const { id } = route.params;
  const ap = useLoad(() => api.get<Appointment>(`/appointments/${id}`), [id]);
  const [result, setResult] = useState<Exclude<ApptStatus, 'scheduled'> | null>(null);
  const [outcome, setOutcome] = useState('');
  const [followUp, setFollowUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const a = ap.data;
  if (!a) return ap.error ? <Screen><ErrorText text={ap.error} /></Screen> : <Loading />;

  const save = async () => {
    if (!result) return;
    setBusy(true);
    try {
      await api.put(`/appointments/${a.id}`, { status: result, outcome, follow_up: followUp });
      setResult(null);
      ap.reload();
      if (result === 'completed' && !followUp) notify('Saved', 'The concern has been marked resolved.');
    } catch (e: any) { notify('Could not save', e.message); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, flex: 1 }}>{a.student_name}</Text>
          <Badge value={a.status} />
        </View>
        <Text style={styles.sub}>{a.student_no} - {a.program_code}</Text>
        <View style={{ marginTop: 10 }}>
          <Row label="When" value={formatDateTime(a.scheduled_at)} />
          <Row label="Type" value={humanize(a.mode)} />
          <Row label={a.mode === 'online' ? 'Link' : 'Location'} value={a.location} />
          <Row label="Advisor" value={a.faculty_name} />
          <Row label="Course" value={a.course} />
          <Row label="Marks" value={a.marks} />
          <Row label="Concern" value={a.case_reason} />
          <Row label="Notes" value={a.notes} />
          <Row label="Outcome" value={a.outcome} />
        </View>
        <ContactButtons phone={a.student_phone} />
      </Card>

      <Button title="Open concern" variant="secondary" onPress={() => navigation.navigate('CaseDetail', { id: a.case_id })} />

      {a.status === 'scheduled' ? (
        <>
          <Button title="Reschedule" variant="secondary"
            onPress={() => navigation.navigate('ScheduleAppointment', { caseId: a.case_id, studentName: a.student_name, appointment: a })} />
          <Card style={{ marginTop: 14 }}>
            <Choice label="After the session" options={RESULTS} value={result} onChange={setResult} />
            {result ? (
              <>
                <Field label={result === 'completed' ? 'What was discussed / agreed' : 'Note'} value={outcome} onChangeText={setOutcome} multiline
                  placeholder={result === 'completed' ? 'e.g. Weekly study plan, referred to tutoring centre' : ''} />
                {result === 'completed' ? (
                  <View style={[styles.rowBetween, { marginBottom: 12 }]}>
                    <Text style={{ color: colors.text, flex: 1 }}>Needs another follow-up session</Text>
                    <Switch value={followUp} onValueChange={setFollowUp} />
                  </View>
                ) : null}
                <Button title="Save" onPress={save} loading={busy} />
              </>
            ) : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
