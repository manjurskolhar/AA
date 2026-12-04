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
import { ChangePasswordScreen, CollegesScreen, MoreScreen, UserFormScreen, UsersScreen } from './src/screens/Admin';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const ICONS: Record<string, string> = { HomeTab: '⌂', StudentsTab: '☰', CasesTab: '!', AppointmentsTab: '◷', MoreTab: '⋯' };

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
      <Tab.Screen name="StudentsTab" component={StudentsScreen} options={{ title: user?.role === 'faculty' ? 'My students' : 'Students' }} />
      <Tab.Screen name="CasesTab" component={CasesScreen} options={{ title: 'Concerns' }} />
      <Tab.Screen name="AppointmentsTab" component={AppointmentsScreen} options={{ title: 'Appointments' }} />
      <Tab.Screen name="MoreTab" component={MoreScreen} options={{ title: user?.role === 'faculty' ? 'Profile' : 'Manage' }} />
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
      ) : (
        <>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="StudentDetail" component={StudentDetailScreen} options={{ title: 'Student' }} />
          <Stack.Screen name="AddStudent" component={AddStudentScreen} options={{ title: 'Add student' }} />
          <Stack.Screen name="UploadStudents" component={UploadStudentsScreen} options={{ title: 'Upload student list' }} />
          <Stack.Screen name="CaseDetail" component={CaseDetailScreen} options={{ title: 'Concern' }} />
          <Stack.Screen name="RaiseCase" component={RaiseCaseScreen} options={{ title: 'Raise concern' }} />
          <Stack.Screen name="ScheduleAppointment" component={ScheduleAppointmentScreen} options={{ title: 'Schedule' }} />
          <Stack.Screen name="AppointmentDetail" component={AppointmentDetailScreen} options={{ title: 'Appointment' }} />
          <Stack.Screen name="Users" component={UsersScreen} options={({ route }: any) => ({
            title: ({ admin: 'Administrators', assistant: 'Assistant admins', faculty: 'Faculty' } as Record<string, string>)[route.params?.role] || 'Users',
          })} />
          <Stack.Screen name="UserForm" component={UserFormScreen} options={({ route }: any) => ({ title: route.params?.user ? 'Edit account' : 'New account' })} />
          <Stack.Screen name="Colleges" component={CollegesScreen} options={{ title: 'Colleges and programs' }} />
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
