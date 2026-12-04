import React from 'react';
import { Linking, Platform, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Appointment } from './api';
import { Badge, Card, Icon, IconName, Pressable, Text, colors, font, humanize, notify, styles } from './ui';

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function DateTimeField({ label, value, onChange }: { label: string; value: Date; onChange: (d: Date) => void }) {
  let control: React.ReactNode;
  if (Platform.OS === 'web') {
    control = React.createElement('input', {
      type: 'datetime-local',
      value: toLocalInput(value),
      onChange: (e: any) => { const d = new Date(e.target.value); if (!Number.isNaN(d.getTime())) onChange(d); },
      style: {
        fontSize: 15, padding: '11px 14px', borderRadius: 10, border: `1px solid ${colors.borderStrong}`,
        fontFamily: font.regular, color: colors.text, backgroundColor: colors.card, minHeight: 48, boxSizing: 'border-box',
      },
    });
  } else if (Platform.OS === 'android') {
    const open = () =>
      DateTimePickerAndroid.open({
        value, mode: 'date', minimumDate: new Date(),
        onChange: (ev, date) => {
          if (ev.type !== 'set' || !date) return;
          DateTimePickerAndroid.open({
            value: date, mode: 'time',
            onChange: (ev2, time) => {
              if (ev2.type !== 'set' || !time) return;
              const d = new Date(date);
              d.setHours(time.getHours(), time.getMinutes(), 0, 0);
              onChange(d);
            },
          });
        },
      });
    control = (
      <Pressable onPress={open} style={styles.input}>
        <Text style={{ fontSize: 16, color: colors.text }}>
          {value.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </Text>
      </Pressable>
    );
  } else {
    control = (
      <View style={{ alignItems: 'flex-start' }}>
        <DateTimePicker value={value} mode="datetime" display="compact" minimumDate={new Date()} onChange={(_e, d) => d && onChange(d)} />
      </View>
    );
  }
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      {control}
    </View>
  );
}

async function open(url: string, what: string) {
  try {
    await Linking.openURL(url);
  } catch {
    notify(`Could not open ${what}`, 'This device may not support it.');
  }
}

/** Call / SMS / WhatsApp / email shortcuts for a student. */
export function ContactButtons({ phone, email }: { phone?: string | null; email?: string | null }) {
  const digits = phone?.replace(/[^\d+]/g, '');
  const items: { label: string; icon: IconName; onPress: () => void }[] = [];
  if (digits) {
    items.push({ label: 'Call', icon: 'call', onPress: () => open(`tel:${digits}`, 'the phone app') });
    items.push({ label: 'SMS', icon: 'chatbubble-ellipses', onPress: () => open(`sms:${digits}`, 'messages') });
    items.push({ label: 'WhatsApp', icon: 'logo-whatsapp', onPress: () => open(`https://wa.me/${digits.replace(/^\+/, '')}`, 'WhatsApp') });
  }
  if (email) items.push({ label: 'Email', icon: 'mail', onPress: () => open(`mailto:${email}`, 'email') });
  if (!items.length) return <Text style={styles.hint}>No phone number or email on file.</Text>;
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
      {items.map((i) => (
        <Pressable key={i.label} onPress={i.onPress} accessibilityRole="button"
          style={({ pressed }) => [{
            flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.primaryLight,
          }, pressed && styles.pressed]}>
          <Icon name={i.icon} size={20} color={colors.primary} />
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.primary }}>{i.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const MODE_ICON: Record<string, IconName> = { in_person: 'location-outline', phone: 'call-outline', online: 'videocam-outline' };

/** An appointment with a calendar-style date block. */
export function AppointmentRow({ a, onPress, showAdvisor, showStatus, title }: {
  a: Pick<Appointment, 'scheduled_at' | 'mode' | 'location' | 'status'> & Partial<Appointment>;
  onPress?: () => void; showAdvisor?: boolean; showStatus?: boolean; title?: string;
}) {
  const d = new Date(a.scheduled_at);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <Card onPress={onPress} style={[styles.listItem, { paddingVertical: 12 }]}>
      <View style={{ width: 52, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
        <Text style={{ backgroundColor: colors.primary, color: '#fff', fontSize: 11, fontWeight: '600', width: '100%', textAlign: 'center', paddingVertical: 2, textTransform: 'uppercase' }}>
          {d.toLocaleDateString(undefined, { month: 'short' })}
        </Text>
        <Text style={{ fontSize: 20, fontWeight: '700', paddingTop: 2 }}>{d.getDate()}</Text>
        <Text style={{ fontSize: 10.5, color: colors.muted, paddingBottom: 4 }}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={1}>{title ?? a.student_name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }}>
          <Icon name="time-outline" size={14} color={colors.muted} />
          <Text style={[styles.sub, { marginTop: 0 }]} numberOfLines={1}>{time}</Text>
          <Icon name={MODE_ICON[a.mode] || 'location-outline'} size={14} color={colors.muted} style={{ marginLeft: 6 }} />
          <Text style={[styles.sub, { marginTop: 0, flexShrink: 1 }]} numberOfLines={1}>{a.location || humanize(a.mode)}</Text>
        </View>
        {showAdvisor && a.faculty_name ? <Text style={styles.meta} numberOfLines={1}>Advisor: {a.faculty_name}</Text> : null}
        {showStatus ? <View style={{ flexDirection: 'row', marginTop: 6 }}><Badge value={a.status} /></View> : null}
      </View>
      {onPress ? <Icon name="chevron-forward" size={18} color={colors.borderStrong} /> : null}
    </Card>
  );
}

/** File types the student-list uploads accept: Excel (.xlsx/.xls), PDF, CSV and web page exports. */
export const STUDENT_LIST_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.oasis.opendocument.spreadsheet', 'application/pdf', 'text/html', 'text/csv',
  'text/comma-separated-values', 'text/plain',
];

/** Tap-to-choose file area for student-list uploads. */
export function FilePickBox({ fileName, onPress }: { fileName?: string | null; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{
      marginTop: 10, borderWidth: 1.5, borderStyle: 'dashed', borderColor: fileName ? colors.ok : colors.borderStrong, borderRadius: 12,
      padding: 18, alignItems: 'center', gap: 6, backgroundColor: fileName ? colors.okLight : '#FAFBFC',
    }, pressed && styles.pressed]}>
      <Icon name={fileName ? 'document-text' : 'cloud-upload-outline'} size={28} color={fileName ? colors.ok : colors.primary} />
      <Text style={{ fontWeight: '600', color: fileName ? colors.ok : colors.primary, textAlign: 'center' }}>{fileName || 'Choose the student list'}</Text>
      <Text style={styles.meta}>{fileName ? 'Tap to choose a different file' : 'Excel, PDF, CSV or web page (.html), up to 5 MB'}</Text>
    </Pressable>
  );
}

type Tone = 'ok' | 'info' | 'danger' | 'muted';
const TONE: Record<Tone, [string, string]> = {
  ok: [colors.okLight, colors.ok], info: [colors.primaryLight, colors.primary], danger: [colors.dangerLight, colors.danger], muted: ['#EEF0F3', colors.muted],
};

/** Counts and row-by-row problems after checking or importing a spreadsheet. */
export function UploadSummaryCard({ title, counts, errors }: {
  title: string; counts: { n: number; label: string; tone: Tone }[]; errors: { row: number; student_no?: string; message: string }[];
}) {
  return (
    <Card>
      <Text style={styles.title}>{title}</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        {counts.map((c) => (
          <View key={c.label} style={{ flex: 1, backgroundColor: TONE[c.tone][0], borderRadius: 10, padding: 10, alignItems: 'center' }}>
            <Text style={{ fontSize: 22, fontWeight: '700', color: TONE[c.tone][1] }}>{c.n}</Text>
            <Text style={{ fontSize: 12.5, color: TONE[c.tone][1], textAlign: 'center' }}>{c.label}</Text>
          </View>
        ))}
      </View>
      {errors.slice(0, 50).map((e, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Icon name="alert-circle-outline" size={16} color={colors.danger} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontSize: 13.5 }}>
            <Text style={{ fontWeight: '600', fontSize: 13.5 }}>Row {e.row}{e.student_no ? ` (${e.student_no})` : ''}: </Text>{e.message}
          </Text>
        </View>
      ))}
      {errors.length > 50 ? <Text style={styles.hint}>and {errors.length - 50} more</Text> : null}
    </Card>
  );
}
