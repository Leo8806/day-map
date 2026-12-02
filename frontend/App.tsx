import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AuthProvider, useAuth } from './src/auth';
import { CalendarProvider } from './src/calendar';
import { NotificationProvider } from './src/notifications';
import { DayProvider } from './src/day';
import { AuthScreen } from './src/components/AuthScreen';
import { MapScreen } from './src/components/MapScreen';
import { colors } from './src/theme';

// On web, Google sign-in returns to this app in a popup window. This hands the
// result back to the main window and closes the popup. No-op on phones.
WebBrowser.maybeCompleteAuthSession();

export default function App() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Root />
    </AuthProvider>
  );
}

function Root() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }
  if (status === 'signedOut') return <AuthScreen />;
  return (
    <CalendarProvider>
      <DayProvider>
        <NotificationProvider><MapScreen /></NotificationProvider>
      </DayProvider>
    </CalendarProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
