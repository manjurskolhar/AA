import React from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth';
import { downloadReport } from './ProgramReport';
import {
  Button, Card, Empty, ErrorText, Icon, LinkText, Loading, SectionTitle, Text, programLabel, colors, formatDate, styles, useLoad,
} from '../ui';

export interface StatusCounts {
  students: number; total: number; open: number; scheduled: number; resolved: number; waiting_long: number;
}
interface CollegeStatus extends StatusCounts { id: number; name: string; programs: number }
interface ProgramStatus extends StatusCounts {
  id: number; name: string; code: string; college_id: number; college_name: string; advisors: number; assistant_name?: string | null;
}
interface AdvisorStatus extends StatusCounts {
  id: number | null; name: string; email?: string | null; oldest_open?: string | null; program_id?: number; program_code?: string;
}

function Legend({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ fontSize: 13, color: colors.muted }}>{label}</Text>
      <Text style={{ fontSize: 13, fontWeight: '600' }}>{n}</Text>
    </View>
  );
}

/** One group's concern status: a stacked bar of to call / booked / solved, and a warning for concerns left waiting. */
export function StatusCard({ title, subtitle, c, onPress }: { title: string; subtitle?: string; c: StatusCounts; onPress?: () => void }) {
  const pct = c.total ? Math.round((c.resolved / c.total) * 100) : 0;
  const seg = (n: number) => (c.total ? `${(n / c.total) * 100}%` : '0%') as `${number}%`;
  return (
    <Card onPress={onPress}>
      <View style={[styles.rowBetween, { alignItems: 'flex-start' }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          <Text style={styles.sub}>
            {subtitle ? `${subtitle}  ·  ` : ''}{c.students} student{c.students === 1 ? '' : 's'}  ·  {c.total} concern{c.total === 1 ? '' : 's'}
          </Text>
          {c.total ? (
            <Text style={{ fontSize: 14, fontWeight: '600', marginTop: 4 }}>
              <Text style={{ color: colors.ok, fontWeight: '600' }}>{c.resolved} completed</Text>
              <Text style={{ color: colors.muted }}>{'  ·  '}</Text>
              <Text style={{ color: c.open + c.scheduled ? colors.danger : colors.muted, fontWeight: '600' }}>{c.open + c.scheduled} left</Text>
            </Text>
          ) : null}
        </View>
        {c.total ? (
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: pct >= 75 ? colors.ok : pct >= 40 ? colors.warn : colors.danger }}>{pct}%</Text>
            <Text style={{ fontSize: 11.5, color: colors.muted }}>completed</Text>
          </View>
        ) : onPress ? <Icon name="chevron-forward" size={18} color={colors.borderStrong} /> : null}
      </View>
      <View style={{ height: 8, backgroundColor: '#EBEEF2', borderRadius: 4, overflow: 'hidden', flexDirection: 'row', marginTop: 14 }}>
        <View style={{ width: seg(c.resolved), backgroundColor: colors.ok }} />
        <View style={{ width: seg(c.scheduled), backgroundColor: '#D9A21B' }} />
        <View style={{ width: seg(c.open), backgroundColor: colors.danger }} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
        <Legend n={c.open} label="To call" color={colors.danger} />
        <Legend n={c.scheduled} label="Booked" color="#D9A21B" />
        <Legend n={c.resolved} label="Completed" color={colors.ok} />
      </View>
      {c.waiting_long ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, backgroundColor: colors.dangerLight, padding: 8, borderRadius: 8 }}>
          <Icon name="time" size={15} color={colors.danger} />
          <Text style={{ color: colors.danger, fontWeight: '500', fontSize: 13, flex: 1 }}>
            {c.waiting_long} waiting more than 7 days with no action
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

function sum(rows: StatusCounts[]): StatusCounts {
  const z = { students: 0, total: 0, open: 0, scheduled: 0, resolved: 0, waiting_long: 0 };
  for (const r of rows) for (const k of Object.keys(z) as (keyof StatusCounts)[]) z[k] += Number(r[k]) || 0;
  return z;
}

function List<T extends StatusCounts>({ load, render, empty, totalTitle, header }: {
  load: ReturnType<typeof useLoad<T[]>>; render: (r: T) => React.ReactNode; empty: string; totalTitle?: string; header?: React.ReactNode;
}) {
  if (!load.data) return load.error ? <View style={{ padding: 16 }}><ErrorText text={load.error} /></View> : <Loading />;
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl refreshing={load.loading} onRefresh={load.reload} />}>
      {header}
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

/** Progress tab: every college for the Advising Unit; a college chairman goes straight to their own college. */
export function ProgressScreen(props: any) {
  const { user } = useAuth();
  if (user?.role === 'chairman') {
    return <ProgramStatusScreen {...props} route={{ ...props.route, params: { collegeId: user.college_id, collegeName: user.college_name } }} />;
  }
  return <CollegeStatusScreen {...props} />;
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
  const { user } = useAuth();
  const collegeId = route.params?.collegeId;
  const load = useLoad(() => api.get<ProgramStatus[]>(`/reports/programs${collegeId ? `?college_id=${collegeId}` : ''}`), [collegeId]);
  const advisors = useLoad(
    () => (user?.role === 'admin' || user?.role === 'chairman') && collegeId
      ? api.get<AdvisorStatus[]>(`/reports/advisors?college_id=${collegeId}`) : Promise.resolve([]),
    [collegeId, user?.role],
  );
  if (user?.role === 'admin' || user?.role === 'chairman') return <CollegeProgramsView load={load} advisors={advisors} navigation={navigation} collegeId={collegeId} />;
  return (
    <List load={load} totalTitle={route.params?.collegeName ? `All programs` : undefined} empty="No programs in this college."
      render={(p) => (
        <StatusCard key={p.id} title={programLabel(p.code, p.name)}
          subtitle={`${p.advisors} advisor${p.advisors === 1 ? '' : 's'}${p.assistant_name ? `, assistant: ${p.assistant_name}` : ''}`} c={p}
          onPress={() => navigation.navigate('AdvisorStatus', { programId: p.id, programName: programLabel(p.code, p.name) })} />
      )} />
  );
}

/** Chairman: each program of a college, and under it every faculty advisor's completed and remaining advising. */
function CollegeProgramsView({ load, advisors, navigation, collegeId }: {
  load: ReturnType<typeof useLoad<ProgramStatus[]>>; advisors: ReturnType<typeof useLoad<AdvisorStatus[]>>; navigation: any; collegeId?: number;
}) {
  const [downloading, setDownloading] = React.useState(false);
  if (!load.data) return load.error ? <View style={{ padding: 16 }}><ErrorText text={load.error} /></View> : <Loading />;
  const reload = () => { load.reload(); advisors.reload(); };
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl refreshing={load.loading || advisors.loading} onRefresh={reload} />}>
      <ErrorText text={advisors.error} />
      {load.data.length > 1 ? <StatusCard title="All programs" c={sum(load.data)} /> : null}
      {load.data.length && collegeId ? (
        <Button small variant="secondary" icon="download-outline" title="Download college report (Excel)" loading={downloading}
          style={{ alignSelf: 'flex-start', marginTop: 4 }}
          onPress={async () => { setDownloading(true); await downloadReport({ college_id: collegeId }); setDownloading(false); }} />
      ) : null}
      {load.data.length === 0 ? <Empty text="No programs in this college." /> : null}
      {load.data.map((p) => {
        const rows = (advisors.data || []).filter((a) => a.program_id === p.id);
        const openReport = () => navigation.navigate('ProgramReport', { programId: p.id, programName: programLabel(p.code, p.name) });
        return (
          <View key={p.id} style={{ marginTop: 8 }}>
            <SectionTitle right={<LinkText title="Full report" onPress={openReport} />}>{programLabel(p.code, p.name)}</SectionTitle>
            <StatusCard title="Whole program" c={p} onPress={openReport}
              subtitle={`${p.advisors} advisor${p.advisors === 1 ? '' : 's'}${p.assistant_name ? `, assistant: ${p.assistant_name}` : ''}`} />
            {rows.map((a) => (
              <StatusCard key={a.id ?? 'none'} title={a.name} c={a}
                subtitle={a.oldest_open ? `Oldest waiting since ${formatDate(a.oldest_open)}` : undefined} />
            ))}
            {advisors.data && !rows.length ? <Text style={[styles.sub, { marginLeft: 4 }]}>No faculty advisors with students in this program yet.</Text> : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

/** Each faculty advisor in a program: have they solved their advisees' problems? */
export function AdvisorStatusScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const programId = route.params?.programId ?? user?.program_id;
  const load = useLoad(() => api.get<AdvisorStatus[]>(`/reports/advisors?program_id=${programId}`), [programId]);
  return (
    <List load={load} totalTitle="Whole program" empty="No students in this program yet."
      header={programId ? (
        <Button small variant="secondary" icon="stats-chart" title="Full program report" style={{ alignSelf: 'flex-start', marginBottom: 8 }}
          onPress={() => navigation.navigate('ProgramReport', { programId, programName: route.params?.programName })} />
      ) : null}
      render={(a) => (
        <StatusCard key={a.id ?? 'none'} title={a.name}
          subtitle={a.oldest_open ? `Oldest waiting since ${formatDate(a.oldest_open)}` : undefined} c={a}
          onPress={a.total && user?.role === 'assistant' ? () => navigation.navigate('CaseList', {
            title: a.name, program_id: programId, advisor_id: a.id ?? 'none',
          }) : undefined} />
      )} />
  );
}
