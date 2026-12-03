import { useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '../auth';
import { colors } from '../theme';

type Mode = 'login' | 'signup';

export function AuthScreen() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signingUp = mode === 'signup';

  function switchMode(next: Mode) {
    setMode(next);
    setConfirmPassword('');
    setError(null);
  }

  function validate(): string | null {
    if (signingUp && !name.trim()) return 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return 'Enter a valid email address.';
    if (signingUp && password.length < 8) return 'Use at least 8 characters for your password.';
    if (!password) return 'Enter your password.';
    if (signingUp && password !== confirmPassword) return 'Passwords do not match.';
    return null;
  }

  async function submit() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (signingUp) await signUp(name, email, password);
      else await signIn(email, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.wordmark}>DAY MAP</Text>
          <Text style={styles.title}>Can I actually make it?</Text>
          <Text style={styles.subtitle}>
            Campus events that already know whether they fit between your classes.
          </Text>

          <View style={styles.toggle}>
            <Pressable
              onPress={() => switchMode('login')}
              style={[styles.toggleItem, !signingUp && styles.toggleOn]}
            >
              <Text style={[styles.toggleText, !signingUp && styles.toggleTextOn]}>Log in</Text>
            </Pressable>
            <Pressable
              onPress={() => switchMode('signup')}
              style={[styles.toggleItem, signingUp && styles.toggleOn]}
            >
              <Text style={[styles.toggleText, signingUp && styles.toggleTextOn]}>Sign up</Text>
            </Pressable>
          </View>

          {signingUp ? (
            <Field
              label="NAME"
              value={name}
              onChangeText={setName}
              placeholder="Fidele Student"
              autoComplete="name"
              textContentType="name"
            />
          ) : null}
          <Field
            label="EMAIL"
            value={email}
            onChangeText={setEmail}
            placeholder="you@upenn.edu"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
          />
          <Field
            key={mode}
            label="PASSWORD"
            value={password}
            onChangeText={setPassword}
            placeholder={signingUp ? 'At least 8 characters' : 'Your password'}
            secureTextEntry
            autoCapitalize="none"
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            textContentType={signingUp ? 'newPassword' : 'password'}
            onSubmitEditing={signingUp ? undefined : submit}
            returnKeyType={signingUp ? "next" : "go"}
          />
          {signingUp && (
            <Field
              label="CONFIRM PASSWORD"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Re-enter your password"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              onSubmitEditing={submit}
              returnKeyType="go"
            />
          )}

          {error ? (
            <View style={styles.error}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={submit}
            disabled={submitting}
            style={({ pressed }) => [styles.submit, (pressed || submitting) && styles.submitPressed]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.submitText}>{signingUp ? 'Create account' : 'Log in'}</Text>
            )}
          </Pressable>

          <Pressable onPress={() => switchMode(signingUp ? 'login' : 'signup')}>
            <Text style={styles.switch}>
              {signingUp ? 'Already have an account? ' : 'New to Day Map? '}
              <Text style={styles.switchLink}>{signingUp ? 'Log in' : 'Create an account'}</Text>
            </Text>
          </Pressable>

          <Text style={styles.footnote}>
            After you sign in, connect Google Calendar from your profile so your classes show up in your day.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, ...input }: { label: string } & ComponentProps<typeof TextInput>) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const isPassword = input.secureTextEntry === true;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputWrap}>
      <TextInput
        {...input}
        secureTextEntry={isPassword && !visible}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={colors.faint}
        style={[styles.input, focused && styles.inputFocused, isPassword && styles.passwordInput]}
      />
      {isPassword && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
          onPress={() => setVisible(v => !v)}
          style={styles.eye}
        >
          <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.muted} />
        </Pressable>
      )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 48, paddingBottom: 32 },
  wordmark: { fontSize: 11, letterSpacing: 1.2, color: colors.muted },
  title: { marginTop: 12, fontSize: 36, lineHeight: 42, color: colors.ink, fontFamily: 'Georgia' },
  subtitle: { marginTop: 10, fontSize: 16, lineHeight: 22, color: colors.muted },
  toggle: {
    marginTop: 28,
    marginBottom: 8,
    flexDirection: 'row',
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 22,
    padding: 3,
    backgroundColor: colors.white,
  },
  toggleItem: { flex: 1, borderRadius: 18, paddingVertical: 9, alignItems: 'center' },
  toggleOn: { backgroundColor: colors.black },
  toggleText: { fontSize: 15, color: colors.ink },
  toggleTextOn: { color: colors.white },
  field: { marginTop: 16 },
  label: { fontSize: 11, letterSpacing: 0.8, color: colors.muted, marginBottom: 6 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    color: colors.ink,
  },
  inputWrap: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 54 },
  eye: { position: 'absolute', right: 4, top: 0, bottom: 0, width: 44, alignItems: 'center', justifyContent: 'center' },
  inputFocused: { borderColor: colors.ink },
  error: { marginTop: 16, backgroundColor: colors.dangerBg, borderRadius: 12, padding: 12 },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  submit: {
    marginTop: 22,
    backgroundColor: colors.orange,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingVertical: 15,
    alignItems: 'center',
  },
  submitPressed: { opacity: 0.8 },
  submitText: { color: colors.white, fontSize: 16 },
  switch: { marginTop: 18, textAlign: 'center', color: colors.muted, fontSize: 14 },
  switchLink: { color: colors.ink, textDecorationLine: 'underline' },
  footnote: { marginTop: 28, textAlign: 'center', color: colors.faint, fontSize: 13, lineHeight: 18 },
});
