import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { SourceSerif4_600SemiBold, SourceSerif4_700Bold } from '@expo-google-fonts/source-serif-4';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme, NavigationState, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/auth';
import { ANDROID, colors, font, fontOf, haptic, Icon, IconName, IOS, Loading, useDevice } from './src/ui';
import LoginScreen from './src/screens/Login';
import { ForgotPasswordScreen, PasswordRequestsScreen, RegisterScreen, RegistrationsScreen } from './src/screens/Register';
import HomeScreen from './src/screens/Home';
import { AddStudentScreen, StudentDetailScreen, StudentsScreen, UploadStudentsScreen } from './src/screens/Students';
import { CaseDetailScreen, CasesScreen, RaiseCaseScreen, ScheduleAppointmentScreen } from './src/screens/Cases';
import { AppointmentDetailScreen, AppointmentsScreen } from './src/screens/Appointments';
import { CourseDetailScreen, CourseFormScreen, CoursesScreen, RosterUploadScreen } from './src/screens/Courses';
import { AdvisorStatusScreen, CollegeStatusScreen, ProgramStatusScreen, ProgressScreen } from './src/screens/Status';
import { ProgramReportScreen } from './src/screens/ProgramReport';
import { AuditScreen, ChangePasswordScreen, CollegesScreen, MoreScreen, UserFormScreen, UsersScreen } from './src/screens/Admin';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// [inactive, active] icons per tab.
const ICONS: Record<string, [IconName, IconName]> = {
  HomeTab: ['home-outline', 'home'],
  StudentsTab: ['people-outline', 'people'],
  CoursesTab: ['book-outline', 'book'],
  CasesTab: ['flag-outline', 'flag'],
  AppointmentsTab: ['calendar-outline', 'calendar'],
  MoreTab: ['settings-outline', 'settings'],
  ProgressTab: ['stats-chart', 'stats-chart'],
};

// Navigation bars in each platform's current style: iOS 26 bars blend into the page (no divider) with a bold
// title; Material 3 top app bars are flat, left-aligned and use a 22pt regular title. The web keeps its white bar.
const headerOptions = Platform.select<object>({
  ios: {
    headerStyle: { backgroundColor: colors.bg },
    headerTitleStyle: { ...fontOf('600'), fontSize: 17, color: colors.text },
    headerTintColor: colors.primary,
    headerShadowVisible: false,
    headerBackButtonDisplayMode: 'minimal',
  },
  android: {
    headerStyle: { backgroundColor: colors.bg },
    headerTitleStyle: { fontWeight: '400', fontSize: 22, color: colors.text },
    headerTitleAlign: 'left',
    headerTintColor: colors.text,
    headerShadowVisible: false,
  },
  default: {
    headerStyle: { backgroundColor: colors.card },
    headerTitleStyle: { fontFamily: font.semibold, fontSize: 17, color: colors.text },
    headerTintColor: colors.primary,
    headerShadowVisible: true,
  },
}) as object;

// Tab pages on iPhone open with a large, left-aligned title, like Apple's own apps.
const iosTabHeader = {
  headerTitleAlign: 'left' as const,
  headerTitleStyle: { fontWeight: '700' as const, fontSize: 30, color: colors.text },
  headerStyle: { backgroundColor: colors.bg, height: 104 },
};

/** iOS 26 tab bar: a floating, frosted-glass capsule above the home indicator. */
function useIosTabBar(phone: boolean) {
  const insets = useSafeAreaInsets();
  return {
    tabBarBackground: () => (
      <View style={[StyleSheet.absoluteFill, { borderRadius: 32, overflow: 'hidden' }]}>
        <BlurView tint="systemChromeMaterialLight" intensity={90} style={StyleSheet.absoluteFill} />
      </View>
    ),
    tabBarStyle: {
      position: 'absolute' as const,
      left: 0, right: 0,
      marginHorizontal: phone ? 16 : 120,
      bottom: Math.max(insets.bottom - 8, 12),
      height: 64, paddingTop: 7, paddingBottom: 7,
      borderRadius: 32, borderTopWidth: 0, backgroundColor: 'rgba(255,255,255,0.55)',
      shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
    },
    tabBarLabelStyle: { fontSize: 10.5, fontWeight: '600' as const },
    tabBarSafeAreaInsets: { bottom: 0 },
  };
}

/** Material 3 navigation bar: the selected tab gets a filled pill behind its icon. */
function useAndroidTabBar() {
  const insets = useSafeAreaInsets();
  return {
    tabBarStyle: { backgroundColor: '#EBEEF4', borderTopWidth: 0, elevation: 0, height: 80 + insets.bottom, paddingTop: 12 },
    tabBarLabelStyle: { fontSize: 12, fontWeight: '500' as const, marginTop: 4 },
    tabBarActiveTintColor: colors.text,
    tabBarInactiveTintColor: colors.muted,
  };
}

function AndroidTabIcon({ name, color, focused }: { name: IconName; color: string; focused: boolean }) {
  return (
    <View style={{ width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
      backgroundColor: focused ? colors.container : 'transparent' }}>
      <Icon name={name} size={24} color={focused ? colors.primaryDark : color} />
    </View>
  );
}

function Tabs() {
  const { user } = useAuth();
  const device = useDevice();
  // Phones: tab bar along the bottom. Tablets in landscape and desktop browsers: a menu down the left side,
  // with labels beside the icons when there is room.
  const side = device.sideMenu;
  const labelled = side && device.width >= 1100;
  const iosBar = useIosTabBar(device.kind === 'phone');
  const androidBar = useAndroidTabBar();
  const nativeBar = !side && IOS ? { ...iosTabHeader, ...iosBar } : !side && ANDROID ? androidBar : {};
  return (
    <Tab.Navigator
      screenListeners={{ tabPress: () => haptic.select() }}
      screenOptions={({ route }) => ({
        ...headerOptions,
        tabBarPosition: side ? 'left' : 'bottom',
        tabBarVariant: side && !labelled ? 'material' : 'uikit',
        tabBarLabelPosition: labelled ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.subtle,
        tabBarActiveBackgroundColor: side ? colors.primaryLight : undefined,
        tabBarLabelStyle: labelled
          ? { ...fontOf('500'), fontSize: 14 }
          : { ...fontOf('500'), fontSize: device.kind === 'phone' ? 11 : 12, lineHeight: 15 },
        tabBarItemStyle: labelled ? { borderRadius: 10, marginHorizontal: 10, marginVertical: 2, paddingHorizontal: 12 } : undefined,
        tabBarStyle: side
          ? { borderRightColor: colors.border, backgroundColor: colors.card, width: labelled ? 220 : undefined, paddingTop: 12 }
          : { borderTopColor: colors.border, backgroundColor: colors.card, ...(Platform.OS === 'web' ? { height: device.kind === 'phone' ? 64 : 70 } : {}) },
        tabBarIcon: ({ color, focused }) => !side && ANDROID
          ? <AndroidTabIcon name={ICONS[route.name][focused ? 1 : 0]} color={color} focused={focused} />
          : <Icon name={ICONS[route.name][focused ? 1 : 0]} size={22} color={color} />,
        ...nativeBar,
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: 'Home', headerShown: false }} />
      {/* The Advising Unit and college chairmen follow advising progress only: no student, concern or appointment lists. */}
      {user?.role === 'admin' || user?.role === 'chairman' ? (
        <Tab.Screen name="ProgressTab" component={ProgressScreen}
          options={{ title: user.role === 'chairman' ? user.college_name || 'Advising progress' : 'Advising progress', tabBarLabel: 'Progress' }} />
      ) : (
        <>
          <Tab.Screen name="StudentsTab" component={StudentsScreen}
            options={{ title: user?.role === 'faculty' ? 'My advisees' : 'Students', tabBarLabel: user?.role === 'faculty' ? 'Advisees' : 'Students' }} />
          {user?.role === 'faculty' ? <Tab.Screen name="CoursesTab" component={CoursesScreen} options={{ title: 'My courses', tabBarLabel: 'Courses' }} /> : null}
          <Tab.Screen name="CasesTab" component={CasesScreen} options={{ title: 'Concerns' }} />
          <Tab.Screen name="AppointmentsTab" component={AppointmentsScreen} options={{ title: 'Appointments', tabBarLabel: 'Schedule' }} />
        </>
      )}
      {/* Faculty reach their profile from the Home header instead, to keep five tabs. */}
      {user?.role !== 'faculty' ? <Tab.Screen name="MoreTab" component={MoreScreen} options={{ title: 'Manage' }} /> : null}
    </Tab.Navigator>
  );
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return (
    <Stack.Navigator screenOptions={{ ...headerOptions, headerBackTitle: 'Back', contentStyle: { backgroundColor: colors.bg } }}>
      {!user ? (
        <>
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false, title: 'Sign in' }} />
          <Stack.Screen name="Register" component={RegisterScreen} options={{ headerShown: false, title: 'Faculty registration' }} />
          <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={{ headerShown: false, title: 'Forgot password' }} />
        </>
      ) : user.must_change_password ? (
        <Stack.Screen name="ForcePassword" component={ChangePasswordScreen} initialParams={{ forced: true }}
          options={{ title: 'Set your password', headerBackVisible: false }} />
      ) : (
        <>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="StudentDetail" component={StudentDetailScreen} options={{ title: 'Student' }} />
          <Stack.Screen name="AddStudent" component={AddStudentScreen} options={{ title: 'Add student' }} />
          <Stack.Screen name="UploadStudents" component={UploadStudentsScreen} options={{ title: 'Upload advisees' }} />
          <Stack.Screen name="CaseDetail" component={CaseDetailScreen} options={{ title: 'Concern' }} />
          <Stack.Screen name="RaiseCase" component={RaiseCaseScreen} options={{ title: 'Raise concern' }} />
          <Stack.Screen name="ScheduleAppointment" component={ScheduleAppointmentScreen} options={{ title: 'Schedule' }} />
          <Stack.Screen name="AppointmentDetail" component={AppointmentDetailScreen} options={{ title: 'Appointment' }} />
          <Stack.Screen name="Users" component={UsersScreen} options={({ route }: any) => ({
            title: ({ admin: 'Academic Advising Unit', chairman: 'College Chairpersons', assistant: 'Assistant Chairpersons', faculty: 'Faculty' } as Record<string, string>)[route.params?.role] || 'Users',
          })} />
          <Stack.Screen name="UserForm" component={UserFormScreen} options={({ route }: any) => ({ title: route.params?.user ? 'Edit account' : 'New account' })} />
          <Stack.Screen name="Colleges" component={CollegesScreen} options={{ title: 'Colleges and programs' }} />
          <Stack.Screen name="CollegeStatus" component={CollegeStatusScreen} options={{ title: 'Status by college' }} />
          <Stack.Screen name="ProgramStatus" component={ProgramStatusScreen} options={({ route }: any) => ({ title: route.params?.collegeName || 'Program status' })} />
          <Stack.Screen name="ProgramReport" component={ProgramReportScreen} options={({ route }: any) => ({ title: route.params?.programName ? `${route.params.programName} report` : 'Program report' })} />
          <Stack.Screen name="AdvisorStatus" component={AdvisorStatusScreen} options={({ route }: any) => ({ title: route.params?.programName || 'Status by faculty' })} />
          <Stack.Screen name="CaseList" component={CasesScreen} options={({ route }: any) => ({ title: route.params?.title || 'Concerns' })} />
          <Stack.Screen name="CourseForm" component={CourseFormScreen} options={{ title: 'Add course' }} />
          <Stack.Screen name="CourseDetail" component={CourseDetailScreen} options={({ route }: any) => ({ title: route.params?.title || 'Course' })} />
          <Stack.Screen name="RosterUpload" component={RosterUploadScreen} options={{ title: 'Course student list' }} />
          <Stack.Screen name="Profile" component={MoreScreen} options={{ title: 'Profile' }} />
          <Stack.Screen name="PasswordRequests" component={PasswordRequestsScreen} options={{ title: 'Password reset requests' }} />
          <Stack.Screen name="Registrations" component={RegistrationsScreen} options={{ title: 'Faculty registrations' }} />
          <Stack.Screen name="Audit" component={AuditScreen} options={{ title: 'Activity log' }} />
          <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ title: 'Change password' }} />
        </>
      )}
    </Stack.Navigator>
  );
}

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: colors.bg, primary: colors.primary } };

/** Phones stay upright; tablets turn freely (landscape gives the side menu). Browsers are left alone. */
function useOrientationRule() {
  const { kind } = useDevice();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const lock = kind === 'phone' ? ScreenOrientation.OrientationLock.PORTRAIT_UP : ScreenOrientation.OrientationLock.DEFAULT;
    ScreenOrientation.lockAsync(lock).catch(() => { /* not supported on this device: keep the system setting */ });
  }, [kind]);
}

/** Name of the screen on show, followed down through nested navigators. */
function activeRoute(state: NavigationState | undefined): string | undefined {
  const route = state?.routes[state.index ?? 0];
  return route?.state ? activeRoute(route.state as NavigationState) : route?.name;
}

// Screens with a dark-blue top, where the clock and battery must be white.
const DARK_TOP = new Set(['Login', 'Register', 'ForgotPassword', 'Tabs', 'HomeTab']);

export default function App() {
  useOrientationRule();
  const nav = useNavigationContainerRef();
  const [route, setRoute] = useState<string | undefined>('Login');
  const [fontsLoaded] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, SourceSerif4_600SemiBold, SourceSerif4_700Bold,
  });
  if (!fontsLoaded) return <Loading />;
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer ref={nav} theme={theme} onReady={() => setRoute(activeRoute(nav.getRootState()))} onStateChange={(st) => setRoute(activeRoute(st))} documentTitle={{ formatter: (o, r) => `${o?.title ?? r?.name ?? 'Home'} | Academic Counselling` }}>
          <Root />
        </NavigationContainer>
      </AuthProvider>
      <StatusBar style={route && DARK_TOP.has(route) ? 'light' : 'dark'} />
    </SafeAreaProvider>
  );
}
