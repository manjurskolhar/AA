import React, { useLayoutEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, Appointment, Dashboard } from '../api';
import { useAuth } from '../auth';
import { Button, Card, Empty, ErrorText, SectionTitle, colors, formatDateTime, humanize, styles, useLoad } from '../ui';
import { StatusCard, StatusCounts } from './Status';

const ROLE_LABEL = { admin: 'Chairman, Academic Advising Unit', assistant: 'Assistant Administrator', faculty: 'Faculty' };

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
  // Admin: status per college. Assistant admin: status per faculty advisor in their program.
  const status = useLoad<(StatusCounts & { id: number | null; name: string; programs?: number })[]>(
    () => user?.role === 'admin' ? api.get('/reports/colleges')
      : user?.role === 'assistant' ? api.get('/reports/advisors') : Promise.resolve([]),
    [user?.role],
  );
  const s = dash.data?.stats;
  const goTab = (tab: string, params?: object) => navigation.navigate(tab, params);
  useLayoutEffect(() => {
    if (user?.role !== 'faculty') return;
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => navigation.navigate('Profile')} style={{ paddingHorizontal: 12 }}>
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 16 }}>Profile</Text>
        </Pressable>
      ),
    });
  }, [navigation, user?.role]);

  return (
    <ScrollView
      style={styles.screenBg}
      contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl refreshing={dash.loading} onRefresh={() => { dash.reload(); upcoming.reload(); status.reload(); }} />}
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
          {user?.role === 'faculty' ? (
            <Stat label="Courses I teach" value={s.courses} onPress={() => goTab('CoursesTab')} />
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

      {status.data?.length ? (
        <>
          <SectionTitle right={
            <Text style={{ color: colors.primary, fontWeight: '600' }}
              onPress={() => navigation.navigate(user?.role === 'admin' ? 'CollegeStatus' : 'AdvisorStatus')}>See all</Text>
          }>
            {user?.role === 'admin' ? 'Status by college' : `Status by faculty - ${user?.program_name || 'your program'}`}
          </SectionTitle>
          {status.data.map((r) => (
            <StatusCard key={r.id ?? 'none'} title={r.name} c={r}
              subtitle={r.programs != null ? `${r.programs} programs` : undefined}
              onPress={() => user?.role === 'admin'
                ? navigation.navigate('ProgramStatus', { collegeId: r.id, collegeName: r.name })
                : r.total ? navigation.navigate('CaseList', { title: r.name, advisor_id: r.id ?? 'none' }) : undefined} />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}
