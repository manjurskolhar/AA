import React from 'react';
import { Text } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/auth';
import { colors, Loading } from './src/ui';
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

const ICONS: Record<string, string> = { HomeTab: '⌂', StudentsTab: '☰', CoursesTab: '▤', CasesTab: '!', AppointmentsTab: '◷', MoreTab: '⋯' };

function Tabs() {
  const { user } = useAuth();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20, fontWeight: '700' }}>{ICONS[route.name]}</Text>,
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: 'Home' }} />
      <Tab.Screen name="StudentsTab" component={StudentsScreen} options={{ title: user?.role === 'faculty' ? 'My advisees' : 'Students' }} />
      {user?.role === 'faculty' ? <Tab.Screen name="CoursesTab" component={CoursesScreen} options={{ title: 'My courses' }} /> : null}
      <Tab.Screen name="CasesTab" component={CasesScreen} options={{ title: 'Concerns' }} />
      <Tab.Screen name="AppointmentsTab" component={AppointmentsScreen} options={{ title: 'Appointments' }} />
      {/* Faculty reach their profile from the Home header instead, to keep five tabs. */}
      {user?.role !== 'faculty' ? <Tab.Screen name="MoreTab" component={MoreScreen} options={{ title: 'Manage' }} /> : null}
    </Tab.Navigator>
  );
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return (
    <Stack.Navigator screenOptions={{ headerTintColor: colors.primary, headerBackTitle: 'Back' }}>
      {!user ? (
        <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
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

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer theme={theme}>
          <Root />
        </NavigationContainer>
      </AuthProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
