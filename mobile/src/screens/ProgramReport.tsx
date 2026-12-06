import React, { useState } from 'react';
import { Linking, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { api, BASE_URL } from '../api';
import { useAuth } from '../auth';
import {
  Button, Card, ErrorText, Loading, SectionTitle, Segmented, Text, colors, formatDate, notify, programLabel, styles, useDevice, useLoad,
} from '../ui';
import { StatusCard } from './Status';

type Period = 'all' | '30' | '90' | '180' | '365';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' },
  { value: '180', label: '6 months' }, { value: '365', label: '1 year' },
];

interface Split { total: number; completed: number; booked: number; to_call: number }
interface Group extends Split { label: string; students: number; with_concerns: number }
interface AdvisorRow extends Split {
  id: number | null; name: string; advisees: number; students_with_concerns: number; waiting_long: number;
  oldest_open?: string | null; avg_days_to_complete: number | null; calls: number; pct_completed: number | null;
}
export interface ProgramReport {
  program: { id: number; code: string; name: string; college_id: number; college_name: string; assistant_name?: string | null };
  period_days: number;
  generated_at: string;
  summary: Split & {
    students: number; without_advisor: number; advisors: number; students_with_concerns: number; waiting_long: number;
    urgent_left: number; left: number; pct_completed: number | null; avg_days_to_complete: number | null;
    oldest_open?: string | null; calls: number; reached: number; pct_reached: number | null;
  };
  calls: { calls: number; reached: number; no_answer: number; left_message: number; wrong_number: number };
  appointments: { total: number; upcoming: number; completed: number; no_show: number; cancelled: number; in_person: number; phone: number; online: number };
  by_reason: (Split & { category: string; label: string })[];
  by_advisor: AdvisorRow[];
  by_course: (Split & { course: string; course_name?: string | null; teacher_name?: string | null; students: number })[];
  by_academic_status: Group[];
  by_level: Group[];
  by_gpa: Group[];
  monthly: { month: string; raised: number; completed: number }[];
}

const counts = (s: Split & { students?: number; waiting_long?: number }, students = s.students ?? 0) => ({
  students, total: s.total, open: s.to_call, scheduled: s.booked, resolved: s.completed, waiting_long: s.waiting_long ?? 0,
});

/** Opens a two-minute download link for an Excel report (the file is built on the server). */
export async function downloadReport(body: { program_id?: number; college_id?: number; days?: number }) {
  try {
    const { url } = await api.post<{ url: string }>('/reports/export', body);
    if (Platform.OS === 'web') {
      const a = document.createElement('a');
      a.href = BASE_URL + url;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else {
      await Linking.openURL(BASE_URL + url);
    }
  } catch (e: any) {
    notify('Could not download the report', e.message);
  }
}

function Figure({ value, label, tone }: { value: string | number; label: string; tone?: 'ok' | 'warn' | 'danger' }) {
  const color = tone === 'ok' ? colors.ok : tone === 'warn' ? colors.warn : tone === 'danger' ? colors.danger : colors.text;
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1, minWidth: 140, backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12 }}>
      <Text style={{ fontSize: 22, fontWeight: '700', color }}>{value}</Text>
      <Text style={{ fontSize: 13, color: colors.muted, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

/** One row of a breakdown: name, a completed/booked/to-call bar, and the counts. */
function BarRow({ label, sub, s }: { label: string; sub?: string; s: Split }) {
  const seg = (n: number) => (s.total ? `${(n / s.total) * 100}%` : '0%') as `${number}%`;
  const pct = s.total ? Math.round((100 * s.completed) / s.total) : null;
  return (
    <View style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={[styles.rowBetween, { alignItems: 'flex-start', gap: 10 }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '600' }} numberOfLines={2}>{label}</Text>
          {sub ? <Text style={[styles.sub, { marginTop: 1 }]} numberOfLines={2}>{sub}</Text> : null}
        </View>
        <Text style={{ fontSize: 13, color: colors.muted, textAlign: 'right' }}>
          {s.total ? <>
            <Text style={{ color: colors.ok, fontWeight: '600', fontSize: 13 }}>{s.completed} done</Text>
            {'  ·  '}
            <Text style={{ color: s.total - s.completed ? colors.danger : colors.muted, fontWeight: '600', fontSize: 13 }}>{s.total - s.completed} left</Text>
            {pct != null ? `  ·  ${pct}%` : ''}
          </> : 'No concerns'}
        </Text>
      </View>
      {s.total ? (
        <View style={{ height: 6, backgroundColor: '#EBEEF2', borderRadius: 3, overflow: 'hidden', flexDirection: 'row', marginTop: 8 }}>
          <View style={{ width: seg(s.completed), backgroundColor: colors.ok }} />
          <View style={{ width: seg(s.booked), backgroundColor: '#D9A21B' }} />
          <View style={{ width: seg(s.to_call), backgroundColor: colors.danger }} />
        </View>
      ) : null}
    </View>
  );
}

function Breakdown({ title, note, children, empty }: { title: string; note?: string; children: React.ReactNode[]; empty?: string }) {
  return (
    <View style={{ marginTop: 8 }}>
      <SectionTitle>{title}</SectionTitle>
      <Card>
        {note ? <Text style={[styles.sub, { marginBottom: 6 }]}>{note}</Text> : null}
        {children.length ? <View style={{ marginTop: -10 }}>{children}</View> : <Text style={styles.sub}>{empty || 'None in this period.'}</Text>}
      </Card>
    </View>
  );
}

const studentsSub = (g: Group) => `${g.students} student${g.students === 1 ? '' : 's'}, ${g.with_concerns} with concerns`;
const days = (d: number | null) => (d == null ? '-' : d < 1 ? 'under a day' : `${d} day${d === 1 ? '' : 's'}`);

/** Everything about advising in one program, as counts only: for the college chairman, the assistant chairman and the Advising Unit. */
export function ProgramReportScreen({ route }: any) {
  const { user } = useAuth();
  const programId = route.params?.programId ?? user?.program_id;
  const [period, setPeriod] = useState<Period>('all');
  const daysParam = period === 'all' ? 0 : Number(period);
  const load = useLoad(() => api.get<ProgramReport>(`/reports/program/${programId}${daysParam ? `?days=${daysParam}` : ''}`), [programId, daysParam]);
  const [busy, setBusy] = useState<'' | 'program' | 'college'>('');
  const { twoColumns: wide } = useDevice();
  const download = async (what: 'program' | 'college') => {
    setBusy(what);
    await downloadReport(what === 'program' ? { program_id: programId, days: daysParam } : { college_id: r?.program.college_id, days: daysParam });
    setBusy('');
  };
  const r = load.data;
  if (!r) return load.error ? <View style={{ padding: 16 }}><ErrorText text={load.error} /></View> : <Loading />;
  const s = r.summary;
  const a = r.appointments;
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl refreshing={load.loading} onRefresh={load.reload} />}>
      <Text style={[styles.title, { fontSize: 20 }]}>{programLabel(r.program.code, r.program.name)}</Text>
      <Text style={styles.sub}>
        {r.program.college_name}  ·  Assistant Chairperson: {r.program.assistant_name || 'not assigned'}
      </Text>
      <View style={{ marginTop: 12 }}>
        <Segmented options={PERIODS} value={period} onChange={setPeriod} />
        <Text style={[styles.sub, { marginTop: 6 }]}>
          {daysParam ? `Concerns raised in the last ${PERIODS.find((p) => p.value === period)?.label.replace('1 year', '12 months')}.` : 'All concerns raised so far.'}
          {' '}Students and advisors are counted as they are today.
        </Text>
      </View>

      <View style={{ marginTop: 12 }}>
        <StatusCard title="Whole program" c={counts(s)}
          subtitle={`${s.advisors} advisor${s.advisors === 1 ? '' : 's'}`} />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
        <Figure value={s.students_with_concerns} label={`of ${s.students} students have concerns`} />
        <Figure value={s.pct_completed == null ? '-' : `${s.pct_completed}%`} label="advising completed"
          tone={s.pct_completed == null ? undefined : s.pct_completed >= 75 ? 'ok' : s.pct_completed >= 40 ? 'warn' : 'danger'} />
        <Figure value={s.waiting_long} label="waiting over 7 days" tone={s.waiting_long ? 'danger' : 'ok'} />
        <Figure value={s.urgent_left} label="urgent, not completed" tone={s.urgent_left ? 'danger' : 'ok'} />
        <Figure value={days(s.avg_days_to_complete)} label="average time to complete" />
        <Figure value={s.calls ? `${s.reached} / ${s.calls}` : '0'} label={s.calls ? `calls reached the student (${s.pct_reached}%)` : 'calls logged'} />
        <Figure value={`${a.completed} / ${a.total}`} label={`appointments held${a.no_show ? `, ${a.no_show} missed` : ''}${a.cancelled ? `, ${a.cancelled} cancelled` : ''}`} />
        <Figure value={s.without_advisor} label="students without an advisor" tone={s.without_advisor ? 'warn' : 'ok'} />
      </View>
      {s.oldest_open ? <Text style={[styles.sub, { marginTop: 8 }]}>Oldest concern still waiting for a call: raised {formatDate(s.oldest_open)}.</Text> : null}

      <SectionTitle>By faculty advisor</SectionTitle>
      <View style={wide ? { flexDirection: 'row', flexWrap: 'wrap', gap: 10 } : undefined}>
        {r.by_advisor.map((x) => (
          <View key={x.id ?? 'none'} style={wide ? { flexBasis: '48%', flexGrow: 1 } : undefined}>
            <StatusCard title={x.name} c={counts(x, x.advisees)}
              subtitle={[
                `${x.students_with_concerns} with concerns`,
                `${x.calls} call${x.calls === 1 ? '' : 's'}`,
                x.avg_days_to_complete != null ? `avg ${days(x.avg_days_to_complete)} to complete` : '',
                x.oldest_open ? `oldest waiting ${formatDate(x.oldest_open)}` : '',
              ].filter(Boolean).join(', ')} />
          </View>
        ))}
      </View>

      <View style={wide ? { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' } : undefined}>
        <View style={wide ? { flexBasis: '48%', flexGrow: 1 } : undefined}>
          <Breakdown title="By reason">
            {r.by_reason.map((x) => <BarRow key={x.category} label={x.label} s={x} />)}
          </Breakdown>
          <Breakdown title="By academic status" note="Students as given in the student list." empty="No students yet.">
            {r.by_academic_status.map((x) => <BarRow key={x.label} label={x.label} sub={studentsSub(x)} s={x} />)}
          </Breakdown>
          <Breakdown title="By GPA" empty="No students yet.">
            {r.by_gpa.map((x) => <BarRow key={x.label} label={x.label} sub={studentsSub(x)} s={x} />)}
          </Breakdown>
        </View>
        <View style={wide ? { flexBasis: '48%', flexGrow: 1 } : undefined}>
          <Breakdown title="By course" note="Courses named when concerns were raised.">
            {r.by_course.map((x) => (
              <BarRow key={x.course + (x.teacher_name || '')} label={x.course_name ? `${x.course}  ${x.course_name}` : x.course}
                sub={[x.teacher_name ? `Teacher: ${x.teacher_name}` : '', `${x.students} student${x.students === 1 ? '' : 's'}`].filter(Boolean).join(', ')} s={x} />
            ))}
          </Breakdown>
          <Breakdown title="By level" empty="No students yet.">
            {r.by_level.map((x) => <BarRow key={x.label} label={x.label === 'Not given' ? x.label : `Level ${x.label}`} sub={studentsSub(x)} s={x} />)}
          </Breakdown>
          <Breakdown title="By month raised">
            {r.monthly.map((m) => (
              <BarRow key={m.month} label={new Date(`${m.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                sub={`${m.raised} raised`} s={{ total: m.raised, completed: m.completed, booked: 0, to_call: m.raised - m.completed }} />
            ))}
          </Breakdown>
        </View>
      </View>

      <SectionTitle>Download</SectionTitle>
      <Card>
        <Text style={styles.sub}>Excel workbook with every table above, for the period chosen. It has no student names or IDs.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
          <Button small icon="download-outline" title="This program" loading={busy === 'program'} onPress={() => download('program')} />
          {user?.role !== 'assistant' ? (
            <Button small variant="secondary" icon="download-outline" title="Whole college, one sheet per program"
              loading={busy === 'college'} onPress={() => download('college')} />
          ) : null}
        </View>
      </Card>
    </ScrollView>
  );
}
