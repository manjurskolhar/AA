import React from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, Appointment, Dashboard } from '../api';
import { useAuth } from '../auth';
import { AppointmentRow } from '../components';
import {
  Empty, ErrorText, Icon, IconName, LinkText, programLabel, SectionTitle, Text, colors, font, styles, useDevice, useFrame, useLoad, Pressable, useBottomSpace
} from '../ui';
import { StatusCard, StatusCounts } from './Status';

export const ROLE_LABEL = { admin: 'Academic Advising Unit', chairman: 'College Chairperson', assistant: 'Assistant Chairperson', faculty: 'Faculty Advisor' };

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

function Stat({ label, value, icon, tone, onPress }: {
  label: string; value: number; icon: IconName; tone: [string, string]; onPress?: () => void;
}) {
  // Two tiles per row on phones, all four in one row on tablets and computers.
  const { kind } = useDevice();
  return (
    <Pressable onPress={onPress} disabled={!onPress}
      style={({ pressed }) => [styles.card, { flexBasis: kind === 'phone' ? '46%' : '22%', flexGrow: 1, marginBottom: 0, padding: 14 }, pressed && styles.pressed]}>
      <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: tone[0], alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={tone[1]} />
      </View>
      <Text style={{ fontSize: 26, fontWeight: '700', color: colors.text, marginTop: 12 }}>{value}</Text>
      <Text style={[styles.sub, { marginTop: 0 }]}>{label}</Text>
    </Pressable>
  );
}

function Action({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, { flex: 1, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 6, marginBottom: 0 }, pressed && styles.pressed]}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={colors.primary} />
      </View>
      <Text style={{ fontSize: 13, fontWeight: '500', marginTop: 8, textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen({ navigation }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const frame = useFrame();
  const bottom = useBottomSpace();
  const dash = useLoad(() => api.get<Dashboard>('/dashboard'));
  // The Advising Unit and college chairmen see progress only, never students or appointments.
  const chairman = user?.role === 'admin' || user?.role === 'chairman';
  const upcoming = useLoad(() => chairman ? Promise.resolve([] as Appointment[]) : api.get<Appointment[]>('/appointments?upcoming=1'), [chairman]);
  // Advising Unit: status per college. College chairman: per program. Assistant chairman: per faculty advisor.
  const status = useLoad<(StatusCounts & { id: number | null; name: string; code?: string; programs?: number })[]>(
    () => user?.role === 'admin' ? api.get('/reports/colleges')
      : user?.role === 'chairman' ? api.get('/reports/programs')
        : user?.role === 'assistant' ? api.get('/reports/advisors') : Promise.resolve([]),
    [user?.role],
  );
  const s = dash.data?.stats;
  const goTab = (tab: string, params?: object) => navigation.navigate(tab, params);
  const where = user?.program_name || user?.college_name;
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <ScrollView
      style={styles.screenBg}
      contentContainerStyle={{ paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={dash.loading} onRefresh={() => { dash.reload(); upcoming.reload(); status.reload(); }} />}
    >
      <View style={{ backgroundColor: colors.primary, paddingTop: insets.top + 18, paddingBottom: 64 }}>
        <View style={frame}>
          <View style={styles.rowBetween}>
            <Text style={{ color: '#AFC0D6', fontSize: 13, fontWeight: '500' }}>{today}</Text>
            <Pressable onPress={() => navigation.navigate(user?.role === 'faculty' ? 'Profile' : 'MoreTab')} hitSlop={10}
              accessibilityLabel="Profile and settings"
              style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="person" size={18} color="#fff" />
            </Pressable>
          </View>
          <Text style={{ color: '#fff', fontSize: 26, fontFamily: font.serif, marginTop: 10 }} numberOfLines={2}>
            {greeting()}{user?.name && !user.name.includes(',') ? `, ${user.name}` : ''}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
            <Icon name="ribbon-outline" size={15} color="#E3C988" />
            <Text style={{ color: '#D5DEEA', fontSize: 14, flexShrink: 1 }} numberOfLines={2}>
              {user && ROLE_LABEL[user.role]}{where ? `  ·  ${where}` : ''}
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.screenContent, frame, { marginTop: -48, paddingTop: 0 }]}>
        <ErrorText text={dash.error} />
        {s?.password_requests ? (
          <Pressable onPress={() => navigation.navigate('PasswordRequests')} accessibilityRole="button"
            style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 12, borderColor: colors.accent, backgroundColor: colors.accentLight, marginBottom: 12 }]}>
            <Icon name="key-outline" size={20} color={colors.accent} />
            <Text style={{ flex: 1, fontWeight: '600' }}>
              {s.password_requests} password reset request{s.password_requests === 1 ? '' : 's'} waiting
            </Text>
            <Icon name="chevron-forward" size={18} color={colors.accent} />
          </Pressable>
        ) : null}
        {s?.registrations_pending ? (
          <Pressable onPress={() => navigation.navigate('Registrations')} accessibilityRole="button"
            style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 12, borderColor: colors.accent, backgroundColor: colors.accentLight, marginBottom: 12 }]}>
            <Icon name="person-add-outline" size={20} color={colors.accent} />
            <Text style={{ flex: 1, fontWeight: '600' }}>
              {s.registrations_pending} faculty registration{s.registrations_pending === 1 ? '' : 's'} waiting for approval
            </Text>
            <Icon name="chevron-forward" size={18} color={colors.accent} />
          </Pressable>
        ) : null}
        {s && chairman ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat label="Concerns raised" value={s.open_cases + s.scheduled_cases + s.resolved_cases} icon="flag" tone={[colors.primaryLight, colors.primary]}
              onPress={() => goTab('ProgressTab')} />
            <Stat label="Advising completed" value={s.resolved_cases} icon="checkmark-done" tone={[colors.okLight, colors.ok]}
              onPress={() => goTab('ProgressTab')} />
            <Stat label="Booked" value={s.scheduled_cases} icon="calendar" tone={[colors.warnLight, colors.warn]}
              onPress={() => goTab('ProgressTab')} />
            <Stat label="Awaiting a call" value={s.open_cases} icon="call" tone={[colors.dangerLight, colors.danger]}
              onPress={() => goTab('ProgressTab')} />
          </View>
        ) : s ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat label={user?.role === 'faculty' ? 'My advisees' : 'Students'} value={s.students} icon="people"
              tone={[colors.primaryLight, colors.primary]} onPress={() => goTab('StudentsTab')} />
            <Stat label="Awaiting a call" value={s.open_cases} icon="call" tone={[colors.dangerLight, colors.danger]}
              onPress={() => goTab('CasesTab')} />
            <Stat label="Upcoming appointments" value={s.upcoming_appointments} icon="calendar" tone={[colors.warnLight, colors.warn]}
              onPress={() => goTab('AppointmentsTab')} />
            <Stat label="Sessions this month" value={s.completed_this_month} icon="checkmark-done" tone={[colors.okLight, colors.ok]} />
          </View>
        ) : null}

        {user?.role === 'faculty' ? (
          <>
            <SectionTitle>Quick actions</SectionTitle>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Action label="Upload advisees" icon="cloud-upload-outline" onPress={() => navigation.navigate('UploadStudents')} />
              <Action label="Raise a concern" icon="flag-outline" onPress={() => navigation.navigate('RaiseCase', {})} />
              <Action label={`My courses (${s?.courses ?? 0})`} icon="book-outline" onPress={() => goTab('CoursesTab')} />
            </View>
            {s?.raised_active ? (
              <Pressable onPress={() => goTab('CasesTab')} style={({ pressed }) => [styles.card, styles.listItem, { marginTop: 10 }, pressed && styles.pressed]}>
                <Icon name="paper-plane-outline" size={20} color={colors.primary} />
                <Text style={{ flex: 1, fontSize: 14 }}>
                  {s.raised_active} concern{s.raised_active === 1 ? '' : 's'} you raised {s.raised_active === 1 ? 'is' : 'are'} still with the advisor
                </Text>
                <Icon name="chevron-forward" size={18} color={colors.borderStrong} />
              </Pressable>
            ) : null}
          </>
        ) : null}

        {!chairman ? (
          <SectionTitle right={upcoming.data?.length ? <LinkText title="All" onPress={() => goTab('AppointmentsTab')} /> : undefined}>
            Upcoming appointments
          </SectionTitle>
        ) : null}
        {!chairman && upcoming.data?.length === 0 ? (
          <View style={styles.card}><Empty icon="calendar-clear-outline" text="No appointments booked. Booked sessions will appear here." /></View>
        ) : null}
        {upcoming.data?.slice(0, 4).map((a) => (
          <AppointmentRow key={a.id} a={a} showAdvisor={user?.role !== 'faculty'}
            onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })} />
        ))}

        {status.data?.length ? (
          <>
            <SectionTitle right={
              <LinkText title="Details" onPress={() => chairman ? goTab('ProgressTab') : navigation.navigate('AdvisorStatus')} />
            }>
              {user?.role === 'admin' ? 'Status by college' : user?.role === 'chairman' ? 'Status by program' : 'Status by faculty advisor'}
            </SectionTitle>
            {status.data.map((r) => (
              <StatusCard key={r.id ?? 'none'} title={r.code ? programLabel(r.code, r.name) : r.name} c={r}
                subtitle={r.programs != null ? `${r.programs} program${r.programs === 1 ? '' : 's'}` : undefined}
                onPress={() => user?.role === 'admin'
                  ? navigation.navigate('ProgramStatus', { collegeId: r.id, collegeName: r.name })
                  : user?.role === 'chairman' ? goTab('ProgressTab')
                    : r.total ? navigation.navigate('CaseList', { title: r.name, advisor_id: r.id ?? 'none' }) : undefined} />
            ))}
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}
