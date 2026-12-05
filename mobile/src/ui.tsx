import React, { useCallback, useContext, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable as RNPressable, PressableProps, ScrollView, StyleSheet, Text as RNText, TextInput, TextInputProps, TextProps,
  TextStyle, View, ViewStyle, useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import * as Haptics from 'expo-haptics';
import { SymbolView, SFSymbol } from 'expo-symbols';
import { MATERIAL, SF_SYMBOLS } from './platformIcons';

// ---------- Platform ----------
/** iPhone/iPad and Android follow their own current design (iOS 26, Material 3); the web keeps the house style. */
export const IOS = Platform.OS === 'ios';
export const ANDROID = Platform.OS === 'android';
export const NATIVE = IOS || ANDROID;

// ---------- Design tokens ----------
export const colors = {
  primary: '#14325C', // university navy
  primaryDark: '#0C2244',
  primaryLight: '#EAF0F8',
  accent: '#B08A3E', // academic gold, used sparingly
  accentLight: '#F7F0E1',
  bg: Platform.select({ ios: '#F2F2F7', android: '#F3F5F9', default: '#F4F5F7' }) as string, // iOS grouped background, M3 surface
  card: '#FFFFFF',
  text: '#17212E',
  muted: '#5D6976',
  subtle: '#8B95A1',
  border: '#E2E6EB',
  borderStrong: '#C9D0D8',
  danger: '#B42318',
  dangerLight: '#FDEDEB',
  warn: '#8F5F00',
  warnLight: '#FFF5DA',
  ok: '#1B7444',
  okLight: '#E5F3EB',
  info: '#1D5DAA',
  infoLight: '#E9F1FC',
  /** Material 3 "secondary container": the pill behind the selected tab and selected segments on Android. */
  container: '#D8E3F3',
};

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  serif: 'SourceSerif4_600SemiBold',
  serifBold: 'SourceSerif4_700Bold',
};

const WEIGHT_FAMILY: Record<string, string> = {
  normal: font.regular, '100': font.regular, '200': font.regular, '300': font.regular, '400': font.regular,
  '500': font.medium, '600': font.semibold, bold: font.bold, '700': font.bold, '800': font.bold, '900': font.bold,
};

/**
 * Text in the app's typeface. Custom fonts carry their weight in the family name, so a fontWeight
 * in the style selects the matching Inter file instead of letting the platform fake bold.
 */
const FAMILY_WEIGHT: Record<string, TextStyle['fontWeight']> = {
  [font.regular]: '400', [font.medium]: '500', [font.semibold]: '600', [font.bold]: '700', [font.serif]: '700', [font.serifBold]: '700',
};

/**
 * Text in the platform's typeface. On iPhone and Android that is the system font (San Francisco, Roboto), as in
 * Apple's and Google's own apps; serif headings become bold system type. On the web it is Inter, where custom fonts
 * carry their weight in the family name, so a fontWeight selects the matching Inter file instead of faking bold.
 */
export function Text({ style, ...props }: TextProps) {
  const flat = (StyleSheet.flatten([styles.text, style]) || {}) as TextStyle;
  if (NATIVE) {
    const { fontFamily, ...rest } = flat;
    const weight = (fontFamily && FAMILY_WEIGHT[fontFamily]) || flat.fontWeight || '400';
    return <RNText {...props} style={{ ...rest, fontWeight: weight }} />;
  }
  const family = flat.fontFamily || WEIGHT_FAMILY[String(flat.fontWeight ?? 'normal')] || font.regular;
  return <RNText {...props} style={{ ...flat, fontFamily: family, fontWeight: 'normal' }} />;
}

/** A text weight for styles not drawn by Text (inputs, navigation headers, tab labels). */
export const fontOf = (weight: '400' | '500' | '600' | '700'): TextStyle =>
  NATIVE ? { fontWeight: weight } : { fontFamily: WEIGHT_FAMILY[weight] };

/** Light tap feedback on iPhone and Android, like system controls. */
export const haptic = {
  select: () => { if (NATIVE) Haptics.selectionAsync().catch(() => {}); },
  tap: () => { if (NATIVE) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); },
};

const RIPPLE = { color: 'rgba(20, 50, 92, 0.10)' };
/** Pressable with the Material ripple on Android (iOS and web dim the pressed item instead). */
export function Pressable(props: PressableProps) {
  return <RNPressable android_ripple={ANDROID ? RIPPLE : undefined} {...props} />;
}

/** Extra bottom space under content when the iPhone tab bar floats over it (translucent, as in iOS). */
export function useBottomSpace() {
  const tabBar = useContext(BottomTabBarHeightContext);
  return IOS && tabBar ? tabBar : 0;
}

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
// ---------- Device and layout ----------
export type DeviceKind = 'phone' | 'tablet' | 'desktop';

/**
 * What the app is running on, from the screen size (and, in a browser, the window size, which can change):
 * phone, tablet (shortest side 600pt or more, e.g. iPad) or desktop (browser window 1024px or wider).
 * Sizes follow from it: content width, side padding, icon scale, and whether there is room for a side menu.
 */
export function useDevice() {
  const { width, height } = useWindowDimensions();
  const shortest = Math.min(width, height);
  const kind: DeviceKind = Platform.OS === 'web'
    ? width >= 1024 ? 'desktop' : width >= 700 ? 'tablet' : 'phone'
    : shortest >= 600 ? 'tablet' : 'phone';
  return {
    kind,
    width,
    landscape: width > height,
    /** Room for navigation down the side instead of along the bottom. */
    sideMenu: width >= 900,
    /** Two columns for lists of cards. */
    twoColumns: width >= 1000,
    contentWidth: kind === 'desktop' ? 1080 : kind === 'tablet' ? 900 : 760,
    pad: kind === 'phone' ? 16 : 24,
    iconScale: kind === 'phone' ? 1 : 1.15,
  };
}

/** Centred, width-limited frame for a screen's content, sized for the device. */
export function useFrame(): ViewStyle {
  const d = useDevice();
  return { maxWidth: d.contentWidth, width: '100%', alignSelf: 'center', paddingHorizontal: d.pad };
}

/** FlatList settings for one column on phones and two side by side on wide screens. */
export function useColumns() {
  const { twoColumns } = useDevice();
  const cols = twoColumns ? 2 : 1;
  return {
    /** Changing numColumns needs a fresh list, so pass this as the list's key. */
    listKey: `cols-${cols}`,
    listProps: cols > 1
      ? { numColumns: 2, columnWrapperStyle: { justifyContent: 'space-between' } as ViewStyle }
      : { numColumns: 1 },
    itemStyle: (cols > 1 ? { width: '49.3%' } : undefined) as ViewStyle | undefined,
  };
}

/** An icon in the platform's own set: SF Symbols on iOS, Material Design on Android, Ionicons on the web. */
export function Icon({ name, size = 20, color = colors.muted, style }: { name: IconName; size?: number; color?: string; style?: TextStyle }) {
  const { iconScale } = useDevice();
  const px = Math.round(size * iconScale);
  const fallback = <Ionicons name={name} size={px} color={color} style={style} />;
  if (IOS && SF_SYMBOLS[name]) {
    return (
      <SymbolView name={SF_SYMBOLS[name] as SFSymbol} size={px} tintColor={color} weight="medium" resizeMode="scaleAspectFit"
        style={[{ width: px, height: px }, style as ViewStyle]} fallback={fallback} />
    );
  }
  if (ANDROID && MATERIAL[name]) {
    return <MaterialCommunityIcons name={MATERIAL[name] as React.ComponentProps<typeof MaterialCommunityIcons>['name']} size={px} color={color} style={style} />;
  }
  return fallback;
}

// ---------- Data loading and dialogs ----------
/** Load data when the screen is focused; returns state plus a reload function. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fn());
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return { data, error, loading, reload: load, setData };
}

/** Cross-platform alert/confirm (Alert.alert has no buttons on web). */
export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}
export function confirm(title: string, message: string, okLabel = 'OK'): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: okLabel, onPress: () => resolve(true) },
    ]),
  );
}

// ---------- Layout ----------
export function Screen({ children, scroll = true, style }: { children: React.ReactNode; scroll?: boolean; style?: ViewStyle }) {
  const frame = useFrame();
  const bottom = useBottomSpace();
  if (!scroll) return <View style={[styles.screen, style]}>{children}</View>;
  return (
    <ScrollView style={styles.screenBg} contentContainerStyle={[styles.screenContent, frame, { paddingBottom: 48 + bottom }, style]}
      keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[]; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

// ---------- Controls ----------
type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const BUTTON: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: '#FFFFFF', border: colors.primary },
  secondary: { bg: colors.card, fg: colors.primary, border: colors.borderStrong },
  danger: { bg: colors.card, fg: colors.danger, border: '#F1C3BE' },
  ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
};
export function Button({
  title, onPress, variant = 'primary', disabled, loading, style, small, icon,
}: {
  title: string; onPress: () => void; variant?: Variant; disabled?: boolean; loading?: boolean;
  style?: ViewStyle; small?: boolean; icon?: IconName;
}) {
  const v = BUTTON[variant];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => { if (variant === 'primary') haptic.tap(); onPress(); }}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button, small && styles.buttonSmall, { backgroundColor: v.bg, borderColor: v.border },
        (disabled || loading) && { opacity: 0.45 }, pressed && styles.pressed, style,
      ]}
    >
      {loading ? <ActivityIndicator color={v.fg} /> : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={small ? 16 : 18} color={v.fg} /> : null}
          <Text style={[styles.buttonText, small && { fontSize: 14 }, { color: v.fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.subtle}
        {...props}
        onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
        style={[styles.input, focused && styles.inputFocused, props.multiline && { minHeight: 96, textAlignVertical: 'top' }, props.style]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function SearchBar({ style, ...props }: TextInputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.search, focused && styles.inputFocused, style as ViewStyle]}>
      <Icon name="search" size={18} color={colors.subtle} />
      <TextInput
        placeholderTextColor={colors.subtle}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        {...props}
        onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
        style={styles.searchInput}
      />
    </View>
  );
}

/** A row of selectable chips: a simple, cross-platform replacement for a dropdown. */
export function Choice<T extends string | number>({
  label, options, value, onChange,
}: { label?: string; options: { value: T; label: string }[]; value: T | null | undefined; onChange: (v: T) => void }) {
  return (
    <View style={{ marginBottom: 16 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.chips}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressable key={String(o.value)} onPress={() => { if (!active) haptic.select(); onChange(o.value); }} accessibilityState={{ selected: active }}
              style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}>
              {active ? <Icon name="checkmark" size={15} color={ANDROID ? colors.primaryDark : '#fff'} /> : null}
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
            </Pressable>
          );
        })}
        {options.length === 0 ? <Text style={styles.hint}>Nothing to choose yet.</Text> : null}
      </View>
    </View>
  );
}

/** Two to four mutually exclusive views of one list. */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  const pick = (v: T) => { if (v !== value) haptic.select(); onChange(v); };
  if (ANDROID) {
    // Material 3 segmented buttons: an outlined pill; the selected part is filled and ticked.
    return (
      <View style={styles.m3Segmented}>
        {options.map((o, i) => {
          const active = o.value === value;
          return (
            <Pressable key={o.value} onPress={() => pick(o.value)} accessibilityState={{ selected: active }}
              style={[styles.m3Segment, i > 0 && styles.m3SegmentDivider, active && { backgroundColor: colors.container }]}>
              {active ? <Icon name="checkmark" size={16} color={colors.primaryDark} /> : null}
              <Text style={{ fontSize: 14, fontWeight: '500', color: active ? colors.primaryDark : colors.text }} numberOfLines={1}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => pick(o.value)} style={[styles.segment, active && styles.segmentActive]}
            accessibilityState={{ selected: active }}>
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- Display ----------
const BADGE: Record<string, { bg: string; fg: string; label?: string }> = {
  open: { bg: colors.dangerLight, fg: colors.danger, label: 'To call' },
  high: { bg: colors.dangerLight, fg: colors.danger, label: 'High priority' },
  scheduled: { bg: colors.warnLight, fg: colors.warn, label: 'Booked' },
  normal: { bg: colors.primaryLight, fg: colors.primary, label: 'Normal' },
  resolved: { bg: colors.okLight, fg: colors.ok, label: 'Solved' },
  completed: { bg: colors.okLight, fg: colors.ok, label: 'Completed' },
  low: { bg: '#EEF0F3', fg: colors.muted, label: 'Low priority' },
  cancelled: { bg: '#EEF0F3', fg: colors.muted, label: 'Cancelled' },
  no_show: { bg: colors.dangerLight, fg: colors.danger, label: 'No-show' },
};
export function Badge({ value, label }: { value: string; label?: string }) {
  const b = BADGE[value] || { bg: colors.primaryLight, fg: colors.primary };
  return (
    <View style={[styles.badge, { backgroundColor: b.bg }]}>
      <View style={[styles.badgeDot, { backgroundColor: b.fg }]} />
      <Text style={[styles.badgeText, { color: b.fg }]}>{label || b.label || humanize(value)}</Text>
    </View>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.section}>{children}</Text>
      {right}
    </View>
  );
}

/** "See all" style link for section headers. */
export function LinkText({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Text style={styles.link}>{title}</Text>
      <Icon name="chevron-forward" size={14} color={colors.primary} />
    </Pressable>
  );
}

export function Empty({ text, icon = 'file-tray-outline' }: { text: string; icon?: IconName }) {
  return (
    <View style={styles.emptyBox}>
      <View style={styles.emptyIcon}><Icon name={icon} size={24} color={colors.subtle} /></View>
      <Text style={styles.empty}>{text}</Text>
    </View>
  );
}

export function ErrorText({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <View style={styles.error}>
      <Icon name="alert-circle" size={18} color={colors.danger} />
      <Text style={styles.errorText}>{text}</Text>
    </View>
  );
}

/** Highlighted note: info (blue), warn (amber) or ok (green). */
export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn' | 'ok'; title?: string; children?: React.ReactNode }) {
  const t = {
    info: [colors.infoLight, colors.info, 'information-circle'],
    warn: [colors.warnLight, colors.warn, 'warning'],
    ok: [colors.okLight, colors.ok, 'checkmark-circle'],
  }[tone] as [string, string, IconName];
  return (
    <View style={[styles.notice, { backgroundColor: t[0] }]}>
      <Icon name={t[2]} size={20} color={t[1]} />
      <View style={{ flex: 1 }}>
        {title ? <Text style={[styles.noticeTitle, { color: t[1] }]}>{title}</Text> : null}
        {typeof children === 'string' ? <Text style={[styles.noticeText, { color: t[1] }]}>{children}</Text> : children}
      </View>
    </View>
  );
}

export function Loading() {
  return <ActivityIndicator style={{ marginTop: 48 }} color={colors.primary} size="large" />;
}

export function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue}>{value}</Text>
    </View>
  );
}

const initials = (name: string) =>
  name.replace(/^(Dr|Prof|Mr|Mrs|Ms)\.?\s+/i, '').split(/[\s,]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

export function Avatar({ name, size = 40, tone = 'primary' }: { name: string; size?: number; tone?: 'primary' | 'accent' | 'muted' }) {
  const [bg, fg] = { primary: [colors.primaryLight, colors.primary], accent: [colors.accentLight, colors.accent], muted: ['#EEF0F3', colors.muted] }[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontWeight: '600', fontSize: size * 0.38 }}>{initials(name) || '?'}</Text>
    </View>
  );
}

/** Standard list row: optional avatar/icon, title, subtitle, a status on the right and a chevron when tappable. */
export function ListItem({ title, subtitle, meta, left, right, onPress, style }: {
  title: string; subtitle?: string | null; meta?: string | null; left?: React.ReactNode; right?: React.ReactNode;
  onPress?: () => void; style?: ViewStyle;
}) {
  return (
    <Card onPress={onPress} style={[styles.listItem, style || {}]}>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={styles.sub} numberOfLines={2}>{subtitle}</Text> : null}
        {meta ? <Text style={styles.meta} numberOfLines={1}>{meta}</Text> : null}
      </View>
      {right}
      {onPress ? <Icon name="chevron-forward" size={18} color={colors.borderStrong} /> : null}
    </Card>
  );
}

export const humanize = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** "CS  ·  Computer Science", or just the code when a program was named with its code. */
export const programLabel = (code?: string | null, name?: string | null) =>
  !name || !code || name.trim().toLowerCase() === code.trim().toLowerCase() ? (code || name || '') : `${code}  ·  ${name}`;

export function formatDateTime(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
export function formatDate(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const shadow = Platform.select<ViewStyle>({
  web: { boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)' } as ViewStyle,
  default: { shadowColor: '#101828', shadowOpacity: 0.05, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
});

export const styles = StyleSheet.create({
  text: { color: colors.text, fontSize: 15 },
  screenBg: { flex: 1, backgroundColor: colors.bg },
  screen: { flex: 1, backgroundColor: colors.bg },
  screenContent: { padding: 16, paddingBottom: 48, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: colors.card, padding: 16, marginBottom: 10,
    ...Platform.select<ViewStyle>({
      // iOS: borderless grouped cards with Apple's smooth (continuous) corners.
      ios: { borderRadius: 20, borderCurve: 'continuous', shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 1 } },
      // Android: Material 3 filled card, flat, with the ripple clipped to its corners.
      android: { borderRadius: 16, overflow: 'hidden' },
      default: { borderRadius: 14, borderWidth: 1, borderColor: colors.border, ...shadow },
    }),
  },
  pressed: ANDROID ? {} : { opacity: 0.85, transform: [{ scale: 0.995 }] },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  button: {
    // Capsule buttons on iOS 26 and Material 3; rounded rectangles on the web.
    borderRadius: NATIVE ? 999 : 10, minHeight: 48, paddingHorizontal: NATIVE ? 22 : 18, alignItems: 'center', justifyContent: 'center',
    ...(ANDROID ? { overflow: 'hidden' } : {}),
    marginVertical: 4, borderWidth: 1,
  },
  buttonSmall: { minHeight: 36, paddingHorizontal: NATIVE ? 16 : 12, borderRadius: NATIVE ? 999 : 8 },
  buttonText: { fontSize: 15, fontWeight: '600' },
  label: { fontSize: 13, fontWeight: '500', color: colors.text, marginBottom: 6 },
  hint: { fontSize: 12.5, color: colors.muted, marginTop: 6, lineHeight: 18 },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10,
    paddingHorizontal: 14, minHeight: 48, paddingVertical: 12, fontSize: 15, color: colors.text, ...fontOf('400'),
  },
  inputFocused: { borderColor: colors.primary, ...Platform.select({ web: { boxShadow: `0 0 0 3px ${colors.primaryLight}` } as ViewStyle, default: {} }) },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderWidth: 1,
    borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 46, marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, ...fontOf('400'), paddingVertical: 10, ...Platform.select({ web: { outlineStyle: 'none' } as unknown as TextStyle, default: {} }) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.borderStrong,
    // Material 3 filter chips are 8dp rounded rectangles; iOS and the web use capsules.
    borderRadius: ANDROID ? 8 : 999, paddingVertical: 7, paddingHorizontal: 14, backgroundColor: colors.card,
    ...(ANDROID ? { overflow: 'hidden', minHeight: 32 } : {}),
  },
  chipActive: ANDROID ? { backgroundColor: colors.container, borderColor: colors.container } : { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '500' },
  chipTextActive: { color: ANDROID ? colors.primaryDark : '#fff' },
  segmented: { flexDirection: 'row', backgroundColor: IOS ? '#E3E3E8' : '#E8EBEF', borderRadius: IOS ? 999 : 10, padding: 3, marginBottom: 12 },
  segment: { flex: 1, paddingVertical: 8, borderRadius: IOS ? 999 : 8, alignItems: 'center' },
  m3Segmented: {
    flexDirection: 'row', borderWidth: 1, borderColor: '#74777F', borderRadius: 999, overflow: 'hidden', marginBottom: 12, minHeight: 40,
  },
  m3Segment: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  m3SegmentDivider: { borderLeftWidth: 1, borderLeftColor: '#74777F' },
  segmentActive: { backgroundColor: colors.card, ...shadow },
  segmentText: { fontSize: 14, fontWeight: '500', color: colors.muted },
  segmentTextActive: { color: colors.text, fontWeight: '600' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 10 },
  section: { fontSize: 16, fontWeight: '600', color: colors.text, flexShrink: 1 },
  link: { color: colors.primary, fontSize: 14, fontWeight: '600' },
  emptyBox: { alignItems: 'center', paddingVertical: 28, gap: 10 },
  emptyIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#EBEEF2', alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.muted, textAlign: 'center', fontSize: 14, maxWidth: 300, lineHeight: 20 },
  error: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: colors.dangerLight, padding: 12, borderRadius: 10, marginBottom: 14,
  },
  errorText: { color: colors.danger, flex: 1, fontSize: 14, lineHeight: 20 },
  notice: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 12, marginBottom: 14, alignItems: 'flex-start' },
  noticeTitle: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  noticeText: { fontSize: 14, lineHeight: 20 },
  title: { fontSize: 15.5, fontWeight: '600', color: colors.text },
  sub: { fontSize: 13.5, color: colors.muted, marginTop: 3, lineHeight: 19 },
  meta: { fontSize: 12.5, color: colors.subtle, marginTop: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  kv: { flexDirection: 'row', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  kvLabel: { width: 100, color: colors.muted, fontSize: 14 },
  kvValue: {
    flex: 1, minWidth: 0, color: colors.text, fontSize: 14, fontWeight: '500',
    ...Platform.select({ web: { wordBreak: 'break-word' } as unknown as TextStyle, default: {} }),
  },
  h1: { fontSize: 22, color: colors.text, fontFamily: font.serif },
});

/** Icon button for a screen header. */
export function HeaderIcon({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={8}
      style={({ pressed }) => [{ paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 4 }, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} size={22} color={colors.primary} />
    </Pressable>
  );
}

/** Numbered step heading for multi-step forms such as uploads. */
export function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, marginBottom: 18 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
        <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

/** Profile-style header for a person or student record. */
export function ProfileHeader({ name, lines }: { name: string; lines: (string | null | undefined)[] }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <Avatar name={name} size={56} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 21, fontFamily: font.serif, color: colors.text }}>{name}</Text>
        {lines.filter(Boolean).map((l, i) => <Text key={i} style={[styles.sub, { marginTop: i ? 1 : 3 }]}>{l}</Text>)}
      </View>
    </View>
  );
}
