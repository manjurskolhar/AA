import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useAuth } from '../auth';
import { BASE_URL } from '../api';
import { Button, Card, ErrorText, Field, colors, styles } from '../ui';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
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
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '700' }}>Academic Counselling</Text>
        <Text style={{ color: '#C9DBEC', fontSize: 15, marginTop: 6, marginBottom: 28 }}>
          Follow up with students who need support
        </Text>
        <Card style={{ padding: 20 }}>
          <ErrorText text={error} />
          <Field label="University email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email"
            keyboardType="email-address" placeholder="name@university.edu" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password"
            onSubmitEditing={submit} placeholder="Password" />
          <Button title="Sign in" onPress={submit} loading={busy} disabled={!email || !password} />
        </Card>
        <Text style={[styles.hint, { color: '#C9DBEC', textAlign: 'center', marginTop: 16 }]}>Server: {BASE_URL}</Text>
      </View>
    </KeyboardAvoidingView>
  );
}
