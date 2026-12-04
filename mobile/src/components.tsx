import React from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, notify, styles } from './ui';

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
      style: { fontSize: 16, padding: 10, borderRadius: 10, border: `1px solid ${colors.border}`, fontFamily: 'inherit' },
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
  const items: { label: string; onPress: () => void }[] = [];
  if (digits) {
    items.push({ label: 'Call', onPress: () => open(`tel:${digits}`, 'the phone app') });
    items.push({ label: 'SMS', onPress: () => open(`sms:${digits}`, 'messages') });
    items.push({ label: 'WhatsApp', onPress: () => open(`https://wa.me/${digits.replace(/^\+/, '')}`, 'WhatsApp') });
  }
  if (email) items.push({ label: 'Email', onPress: () => open(`mailto:${email}`, 'email') });
  if (!items.length) return <Text style={styles.hint}>No phone or email on file.</Text>;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
      {items.map((i) => (
        <Pressable key={i.label} onPress={i.onPress} style={[styles.chip, { borderColor: colors.primary }]}>
          <Text style={[styles.chipText, { color: colors.primary, fontWeight: '600' }]}>{i.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
