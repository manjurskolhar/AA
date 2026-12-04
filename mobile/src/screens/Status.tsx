import React from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth';
import { Card, Empty, ErrorText, Loading, colors, formatDate, styles, useLoad } from '../ui';

export interface StatusCounts {
  students: number; total: number; open: number; scheduled: number; resolved: number; waiting_long: number;
}
interface CollegeStatus extends StatusCounts { id: number; name: string; programs: number }
interface ProgramStatus extends StatusCounts {
  id: number; name: string; code: string; college_id: number; college_name: string; advisors: number; assistant_name?: string | null;
}
interface AdvisorStatus extends StatusCounts { id: number | null; name: string; email?: string | null; oldest_open?: string | null }

function Count({ n, label, color, bg }: { n: number; label: string; color: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 8, alignItems: 'center', flex: 1 }}>
      <Text style={{ color, fontSize: 18, fontWeight: '700' }}>{n}</Text>
      <Text style={{ color, fontSize: 11, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

/** One group's concern status: counts, a solved bar, and a warning for concerns left waiting. */
export function StatusCard({ title, subtitle, c, onPress }: { title: string; subtitle?: string; c: StatusCounts; onPress?: () => void }) {
  const pct = c.total ? Math.round((c.resolved / c.total) * 100) : 0;
  return (
    <Card onPress={onPress}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { flex: 1 }]} numberOfLines={2}>{title}</Text>
        {onPress ? <Text style={{ color: colors.primary, fontSize: 18 }}>›</Text> : null}
      </View>
      <Text style={styles.sub}>
        {subtitle ? `${subtitle} - ` : ''}{c.students} student{c.students === 1 ? '' : 's'} - {c.total} concern{c.total === 1 ? '' : 's'}
      </Text>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
        <Count n={c.open} label="To call" color={colors.danger} bg={colors.dangerLight} />
        <Count n={c.scheduled} label="Booked" color={colors.warn} bg={colors.warnLight} />
        <Count n={c.resolved} label="Solved" color={colors.ok} bg={colors.okLight} />
      </View>
      {c.total ? (
        <View style={{ marginTop: 10 }}>
          <View style={{ height: 8, backgroundColor: colors.border, borderRadius: 4, overflow: 'hidden', flexDirection: 'row' }}>
            <View style={{ width: `${pct}%`, backgroundColor: colors.ok }} />
          </View>
          <Text style={[styles.hint, { marginTop: 4 }]}>{pct}% of concerns solved</Text>
        </View>
      ) : null}
      {c.waiting_long ? (
        <Text style={{ color: colors.danger, marginTop: 6, fontWeight: '600', fontSize: 13 }}>
          {c.waiting_long} waiting more than 7 days without action
        </Text>
      ) : null}
    </Card>
  );
}

function sum(rows: StatusCounts[]): StatusCounts {
  const z = { students: 0, total: 0, open: 0, scheduled: 0, resolved: 0, waiting_long: 0 };
  for (const r of rows) for (const k of Object.keys(z) as (keyof StatusCounts)[]) z[k] += Number(r[k]) || 0;
  return z;
}

function List<T extends StatusCounts>({ load, render, empty, totalTitle }: {
  load: ReturnType<typeof useLoad<T[]>>; render: (r: T) => React.ReactNode; empty: string; totalTitle?: string;
}) {
  if (!load.data) return load.error ? <View style={{ padding: 16 }}><ErrorText text={load.error} /></View> : <Loading />;
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl refreshing={load.loading} onRefresh={load.reload} />}>
      {totalTitle && load.data.length > 1 ? (
        <View style={{ marginBottom: 6 }}>
          <StatusCard title={totalTitle} c={sum(load.data)} />
        </View>
      ) : null}
      {load.data.length === 0 ? <Empty text={empty} /> : null}
      {load.data.map(render)}
    </ScrollView>
  );
}

/** Admin: every college. */
export function CollegeStatusScreen({ navigation }: any) {
  const load = useLoad(() => api.get<CollegeStatus[]>('/reports/colleges'));
  return (
    <List load={load} totalTitle="Whole university" empty="No colleges yet."
      render={(c) => (
        <StatusCard key={c.id} title={c.name} subtitle={`${c.programs} program${c.programs === 1 ? '' : 's'}`} c={c}
          onPress={() => navigation.navigate('ProgramStatus', { collegeId: c.id, collegeName: c.name })} />
      )} />
  );
}

/** Programs within a college (admin), or the assistant admin's own program. */
export function ProgramStatusScreen({ route, navigation }: any) {
  const collegeId = route.params?.collegeId;
  const load = useLoad(() => api.get<ProgramStatus[]>(`/reports/programs${collegeId ? `?college_id=${collegeId}` : ''}`), [collegeId]);
  return (
    <List load={load} totalTitle={route.params?.collegeName ? `All programs` : undefined} empty="No programs in this college."
      render={(p) => (
        <StatusCard key={p.id} title={`${p.code} - ${p.name}`}
          subtitle={`${p.advisors} advisor${p.advisors === 1 ? '' : 's'}${p.assistant_name ? `, assistant: ${p.assistant_name}` : ''}`} c={p}
          onPress={() => navigation.navigate('AdvisorStatus', { programId: p.id, programName: `${p.code} - ${p.name}` })} />
      )} />
  );
}

/** Each faculty advisor in a program: have they solved their advisees' problems? */
export function AdvisorStatusScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const programId = route.params?.programId ?? user?.program_id;
  const load = useLoad(() => api.get<AdvisorStatus[]>(`/reports/advisors?program_id=${programId}`), [programId]);
  return (
    <List load={load} totalTitle="Whole program" empty="No students in this program yet."
      render={(a) => (
        <StatusCard key={a.id ?? 'none'} title={a.name}
          subtitle={a.oldest_open ? `oldest waiting since ${formatDate(a.oldest_open)}` : undefined} c={a}
          onPress={a.total ? () => navigation.navigate('CaseList', {
            title: a.name, program_id: programId, advisor_id: a.id ?? 'none',
          }) : undefined} />
      )} />
  );
}
