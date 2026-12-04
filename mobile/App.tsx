import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { SourceSerif4_600SemiBold, SourceSerif4_700Bold } from '@expo-google-fonts/source-serif-4';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/auth';
import { colors, font, Icon, IconName, Loading, useDevice } from './src/ui';
import LoginScreen from './src/screens/Login';
import HomeScreen from './src/screens/Home';
import { AddStudentScreen, StudentDetailScreen, StudentsScreen, UploadStudentsScreen } from './src/screens/Students';
import { CaseDetailScreen, CasesScreen, RaiseCaseScreen, ScheduleAppointmentScreen } from './src/screens/Cases';
import { AppointmentDetailScreen, AppointmentsScreen } from './src/screens/Appointments';
import { CourseDetailScreen, CourseFormScreen, CoursesScreen, RosterUploadScreen } from './src/screens/Courses';
import { AdvisorStatusScreen, CollegeStatusScreen, ProgramStatusScreen } from './src/screens/Status';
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
};

const headerOptions = {
  headerStyle: { backgroundColor: colors.card },
  headerTitleStyle: { fontFamily: font.semibold, fontSize: 17, color: colors.text },
  headerTintColor: colors.primary,
  headerShadowVisible: true,
};

function Tabs() {
  const { user } = useAuth();
  const device = useDevice();
  // Phones: tab bar along the bottom. Tablets in landscape and desktop browsers: a menu down the left side,
  // with labels beside the icons when there is room.
  const side = device.sideMenu;
  const labelled = side && device.width >= 1100;
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        ...headerOptions,
        tabBarPosition: side ? 'left' : 'bottom',
        tabBarVariant: side && !labelled ? 'material' : 'uikit',
        tabBarLabelPosition: labelled ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.subtle,
        tabBarActiveBackgroundColor: side ? colors.primaryLight : undefined,
        tabBarLabelStyle: labelled
          ? { fontFamily: font.medium, fontSize: 14 }
          : { fontFamily: font.medium, fontSize: device.kind === 'phone' ? 11 : 12, lineHeight: 15 },
        tabBarItemStyle: labelled ? { borderRadius: 10, marginHorizontal: 10, marginVertical: 2, paddingHorizontal: 12 } : undefined,
        tabBarStyle: side
          ? { borderRightColor: colors.border, backgroundColor: colors.card, width: labelled ? 220 : undefined, paddingTop: 12 }
          : { borderTopColor: colors.border, backgroundColor: colors.card, ...(Platform.OS === 'web' ? { height: device.kind === 'phone' ? 64 : 70 } : {}) },
        tabBarIcon: ({ color, focused }) => <Icon name={ICONS[route.name][focused ? 1 : 0]} size={22} color={color} />,
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: 'Home', headerShown: false }} />
      <Tab.Screen name="StudentsTab" component={StudentsScreen}
        options={{ title: user?.role === 'faculty' ? 'My advisees' : 'Students', tabBarLabel: user?.role === 'faculty' ? 'Advisees' : 'Students' }} />
      {user?.role === 'faculty' ? <Tab.Screen name="CoursesTab" component={CoursesScreen} options={{ title: 'My courses', tabBarLabel: 'Courses' }} /> : null}
      <Tab.Screen name="CasesTab" component={CasesScreen} options={{ title: 'Concerns' }} />
      <Tab.Screen name="AppointmentsTab" component={AppointmentsScreen} options={{ title: 'Appointments', tabBarLabel: 'Schedule' }} />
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
        <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false, title: 'Sign in' }} />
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
            title: ({ admin: 'Academic Advising Unit', assistant: 'Assistant admins', faculty: 'Faculty' } as Record<string, string>)[route.params?.role] || 'Users',
          })} />
          <Stack.Screen name="UserForm" component={UserFormScreen} options={({ route }: any) => ({ title: route.params?.user ? 'Edit account' : 'New account' })} />
          <Stack.Screen name="Colleges" component={CollegesScreen} options={{ title: 'Colleges and programs' }} />
          <Stack.Screen name="CollegeStatus" component={CollegeStatusScreen} options={{ title: 'Status by college' }} />
          <Stack.Screen name="ProgramStatus" component={ProgramStatusScreen} options={({ route }: any) => ({ title: route.params?.collegeName || 'Program status' })} />
          <Stack.Screen name="AdvisorStatus" component={AdvisorStatusScreen} options={({ route }: any) => ({ title: route.params?.programName || 'Status by faculty' })} />
          <Stack.Screen name="CaseList" component={CasesScreen} options={({ route }: any) => ({ title: route.params?.title || 'Concerns' })} />
          <Stack.Screen name="CourseForm" component={CourseFormScreen} options={{ title: 'Add course' }} />
          <Stack.Screen name="CourseDetail" component={CourseDetailScreen} options={({ route }: any) => ({ title: route.params?.title || 'Course' })} />
          <Stack.Screen name="RosterUpload" component={RosterUploadScreen} options={{ title: 'Course student list' }} />
          <Stack.Screen name="Profile" component={MoreScreen} options={{ title: 'Profile' }} />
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

export default function App() {
  useOrientationRule();
  const [fontsLoaded] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, SourceSerif4_600SemiBold, SourceSerif4_700Bold,
  });
  if (!fontsLoaded) return <Loading />;
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer theme={theme} documentTitle={{ formatter: (o, r) => `${o?.title ?? r?.name ?? 'Home'} | Academic Counselling` }}>
          <Root />
        </NavigationContainer>
      </AuthProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
