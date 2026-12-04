import React, { useState } from 'react';
import { RefreshControl, SectionList, Switch, View } from 'react-native';
import { api, Appointment, ApptStatus } from '../api';
import { useAuth } from '../auth';
import { AppointmentRow, ContactButtons } from '../components';
import {
  Avatar, Badge, Button, Card, Choice, Empty, ErrorText, Field, Loading, Notice, Row, Screen, SectionTitle, Segmented, Text, colors,
  formatDateTime, humanize, notify, styles, useLoad, useFrame, useBottomSpace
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
  const frame = useFrame();
  const bottom = useBottomSpace();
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
      <View style={{ ...frame, paddingTop: 16, paddingBottom: 0 }}>
        <Segmented options={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'History' }]} value={view} onChange={setView} />
        <ErrorText text={list.error} />
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(a) => String(a.id)}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ ...frame, paddingBottom: 48 + bottom }}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListEmptyComponent={list.loading ? undefined : (
          <Empty icon="calendar-clear-outline" text={view === 'upcoming' ? 'No appointments booked. Book one from a concern.' : 'No past appointments yet.'} />
        )}
        renderSectionHeader={({ section }) => <Text style={{ fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 14, marginBottom: 8 }}>{section.title}</Text>}
        renderItem={({ item: a }) => {
          const overdue = a.status === 'scheduled' && new Date(a.scheduled_at) < new Date();
          return (
            <View>
              <AppointmentRow a={a} showAdvisor={user?.role !== 'faculty'} showStatus={a.status !== 'scheduled'}
                onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })} />
              {overdue ? (
                <Text style={{ color: colors.danger, fontSize: 12.5, fontWeight: '500', marginTop: -4, marginBottom: 10, marginLeft: 4 }}>
                  This session has passed. Record how it went.
                </Text>
              ) : null}
            </View>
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
      if (result === 'completed' && !followUp) notify('Session recorded', 'The concern is now marked as solved.');
    } catch (e: any) { notify('Could not save', e.message); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar name={a.student_name} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={styles.h1}>{a.student_name}</Text>
            <Text style={styles.sub}>Student ID {a.student_no}  ·  {a.program_code}</Text>
          </View>
        </View>
        <View style={{ marginTop: 12 }}><Badge value={a.status} /></View>
        <ContactButtons phone={a.student_phone} />
        <View style={{ marginTop: 12 }}>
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
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="View concern" icon="flag-outline" variant="secondary" style={{ flex: 1 }}
          onPress={() => navigation.navigate('CaseDetail', { id: a.case_id })} />
        {a.status === 'scheduled' ? (
          <Button title="Reschedule" icon="time-outline" variant="secondary" style={{ flex: 1 }}
            onPress={() => navigation.navigate('ScheduleAppointment', { caseId: a.case_id, studentName: a.student_name, appointment: a })} />
        ) : null}
      </View>

      {a.status === 'scheduled' ? (
        <>
          <SectionTitle>Record the session</SectionTitle>
          <Card>
            <Choice label="How did it go?" options={RESULTS} value={result} onChange={setResult} />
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
                <Button title="Save session record" icon="checkmark" onPress={save} loading={busy} />
              </>
            ) : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
