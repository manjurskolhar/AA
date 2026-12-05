import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useAuth } from '../auth';
import { BASE_URL } from '../api';
import { Button, ErrorText, Field, Icon, Text, colors, font, styles } from '../ui';

export default function LoginScreen({ navigation }: any) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email || !password) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.primary }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }} keyboardShouldPersistTaps="handled">
        <View style={{ maxWidth: 420, width: '100%', alignSelf: 'center' }}>
          <View style={{ alignItems: 'center', marginBottom: 28 }}>
            <View style={{
              width: 64, height: 64, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center', marginBottom: 16,
            }}>
              <Icon name="school" size={32} color="#E3C988" />
            </View>
            <Text style={{ color: '#C7D3E3', fontSize: 12, fontWeight: '600', letterSpacing: 1.6, textTransform: 'uppercase' }}>
              Academic Advising Unit
            </Text>
            <Text style={{ color: '#fff', fontSize: 30, fontFamily: font.serif, marginTop: 6, textAlign: 'center' }}>
              Academic Counselling
            </Text>
            <Text style={{ color: '#C7D3E3', fontSize: 15, marginTop: 8, textAlign: 'center', lineHeight: 22 }}>
              Supporting every student through follow-up and advising
            </Text>
          </View>

          <View style={[styles.card, { padding: 24, borderRadius: 16, borderWidth: 0 }]}>
            <Text style={{ fontSize: 20, fontFamily: font.serif, color: colors.text }}>Sign in</Text>
            <Text style={[styles.sub, { marginBottom: 20 }]}>Use your university email and password.</Text>
            <ErrorText text={error} />
            <Field label="University email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email"
              keyboardType="email-address" placeholder="name@university.edu" />
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password"
              onSubmitEditing={submit} placeholder="Enter your password" />
            <Button title="Sign in" onPress={submit} loading={busy} disabled={!email || !password} style={{ marginTop: 4 }} />
            <Button title="Forgot password?" variant="ghost" small onPress={() => navigation.navigate('ForgotPassword')} style={{ marginTop: 6, alignSelf: 'center' }} />
            <View style={{ borderTopWidth: 1, borderTopColor: colors.border, marginTop: 20, paddingTop: 16, alignItems: 'center' }}>
              <Text style={styles.sub}>Faculty member without an account?</Text>
              <Button title="Register as faculty" variant="ghost" small icon="person-add-outline" onPress={() => navigation.navigate('Register')} style={{ marginTop: 4 }} />
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 20 }}>
            <Icon name="lock-closed" size={13} color="#9FB1C8" />
            <Text style={{ color: '#9FB1C8', fontSize: 12.5 }}>For authorised university staff. Activity is recorded.</Text>
          </View>
          {__DEV__ ? <Text style={{ color: '#7E93AE', fontSize: 11, textAlign: 'center', marginTop: 6 }}>Server: {BASE_URL}</Text> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
