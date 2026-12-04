import React from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, Appointment, Dashboard } from '../api';
import { useAuth } from '../auth';
import { Button, Card, Empty, ErrorText, SectionTitle, colors, formatDateTime, humanize, styles, useLoad } from '../ui';

const ROLE_LABEL = { admin: 'Administrator', assistant: 'Assistant Administrator', faculty: 'Faculty' };

function Stat({ label, value, tone, onPress }: { label: string; value: number; tone?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.card, { flexBasis: '47%', flexGrow: 1, marginBottom: 0 }]}>
      <Text style={{ fontSize: 28, fontWeight: '700', color: tone || colors.text }}>{value}</Text>
      <Text style={styles.sub}>{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen({ navigation }: any) {
  const { user } = useAuth();
  const dash = useLoad(() => api.get<Dashboard>('/dashboard'));
  const upcoming = useLoad(() => api.get<Appointment[]>('/appointments?upcoming=1'));
  const s = dash.data?.stats;
  const goTab = (tab: string, params?: object) => navigation.navigate(tab, params);

  return (
    <ScrollView
      style={styles.screenBg}
      contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl refreshing={dash.loading} onRefresh={() => { dash.reload(); upcoming.reload(); }} />}
    >
      <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>Hello, {user?.name}</Text>
      <Text style={[styles.sub, { marginBottom: 14 }]}>
        {user && ROLE_LABEL[user.role]}
        {user?.program_name ? ` - ${user.program_name}` : user?.college_name ? ` - ${user.college_name}` : ''}
      </Text>
      <ErrorText text={dash.error} />

      {s ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Stat label={user?.role === 'faculty' ? 'My advisees' : 'Students'} value={s.students} onPress={() => goTab('StudentsTab')} />
          <Stat label="Need counselling" value={s.open_cases} tone={colors.danger} onPress={() => goTab('CasesTab')} />
          <Stat label="Appointments ahead" value={s.upcoming_appointments} tone={colors.warn} onPress={() => goTab('AppointmentsTab')} />
          <Stat label="Counselled this month" value={s.completed_this_month} tone={colors.ok} />
          {user?.role === 'faculty' ? (
            <Stat label="Concerns I raised (open)" value={s.raised_active} onPress={() => goTab('CasesTab')} />
          ) : null}
        </View>
      ) : null}

      {user?.role === 'faculty' ? (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <Button title="Upload my advisees" style={{ flex: 1 }} onPress={() => navigation.navigate('UploadStudents')} />
          <Button title="Raise concern" variant="secondary" style={{ flex: 1 }} onPress={() => navigation.navigate('RaiseCase', {})} />
        </View>
      ) : null}

      <SectionTitle>Next appointments</SectionTitle>
      {upcoming.data?.length === 0 ? <Empty text="No appointments scheduled." /> : null}
      {upcoming.data?.slice(0, 5).map((a) => (
        <Card key={a.id} onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>{a.student_name}</Text>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>{formatDateTime(a.scheduled_at)}</Text>
          </View>
          <Text style={styles.sub}>
            {humanize(a.mode)}{a.location ? ` - ${a.location}` : ''}{user?.role !== 'faculty' && a.faculty_name ? ` - ${a.faculty_name}` : ''}
          </Text>
        </Card>
      ))}

      {dash.data?.breakdown.length ? (
        <>
          <SectionTitle>{user?.role === 'admin' ? 'By college' : 'By faculty member'}</SectionTitle>
          {dash.data.breakdown.map((b) => (
            <Card key={b.id} style={styles.rowBetween as any}>
              <Text style={[styles.title, { flex: 1, fontSize: 15 }]}>{b.label}</Text>
              <Text style={styles.sub}>{b.students} students</Text>
              <Text style={{ color: b.active_cases ? colors.danger : colors.muted, fontWeight: '600', marginLeft: 10 }}>
                {b.active_cases} active
              </Text>
            </Card>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}
