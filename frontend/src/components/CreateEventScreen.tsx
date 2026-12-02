import { RepeatFields, noRepeat, type Repeat } from './RepeatFields';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Switch,
  View,
} from 'react-native';

import { eventsApi, type CampusBuilding, type SubmittedEvent } from '../api';
import { useAuth } from '../auth';
import { categories } from '../data';
import { useDay } from '../day';
import { colors } from '../theme';
import { campusDateLabel, campusRange, campusWallClockStamp, parseClock, upcomingCampusDates } from '../time';

const DAYS_AHEAD = 7;

export function CreateEventScreen({ onClose, onViewMap }: { onClose: () => void; onViewMap: () => void }) {
  const { user } = useAuth();
  const day = useDay();
  const dates = useMemo(() => upcomingCampusDates(DAYS_AHEAD), []);

  const [buildings, setBuildings] = useState<CampusBuilding[] | null>(null);
  const [repeat,setRepeat]=useState<Repeat>(noRepeat);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [registrationUrl, setRegistrationUrl] = useState('');
  const [speakerMessages, setSpeakerMessages] = useState(false);
  const [building, setBuilding] = useState<string | null>(null);
  const [customLocation,setCustomLocation]=useState('');
  const [room, setRoom] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [dateIndex, setDateIndex] = useState(0);
  const [startText, setStartText] = useState('');
  const [endText, setEndText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<SubmittedEvent | null>(null);

  useEffect(() => {
    eventsApi
      .buildings()
      .then(setBuildings)
      .catch((e) => {
        setBuildings([]);
        setError(e instanceof Error ? e.message : 'Could not load buildings');
      });
  }, []);

  function validate(): string | null {
    if (!title.trim()) return 'Give your event a title.';
    if (!building || (building==='Other location'&&!customLocation.trim())) return 'Choose or enter a location.';
    if (!category) return 'Pick a category.';
    const start = parseClock(startText);
    const end = parseClock(endText);
    if (start == null) return 'Enter a start time like 2:30 PM.';
    if (end == null) return 'Enter an end time like 3:30 PM.';
    if (end <= start) return 'The end time has to be after the start time.';
    if (!description.trim()) return 'Add a short description.';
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
      const date = dates[dateIndex];
      // The building name comes first so the backend can place the pin; the room is extra detail.
      const venue=building==='Other location'?customLocation.trim():building!;
      const location = room.trim() ? `${venue}, ${room.trim()}` : venue;
      const event = await eventsApi.create({
        ...repeat,
        title: title.trim(),
        description: description.trim(),
        speaker_messages: speakerMessages,
        registration_url: registrationUrl.trim() || undefined,
        location,
        category: category!,
        start_time: campusWallClockStamp(date, parseClock(startText)!),
        end_time: campusWallClockStamp(date, parseClock(endText)!),
      });
      setCreated(event);
      if (event.status === 'approved') await day.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the event');
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    const live = created.status === 'approved';
    const today = dateIndex === 0;
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Header title="Event created" onClose={onClose} />
        <View style={[styles.card, live ? styles.liveCard : styles.pendingCard]}>
          <Text style={styles.badge}>{live ? 'PUBLISHED' : 'WAITING FOR APPROVAL'}</Text>
          <Text style={styles.cardTitle}>{created.title}</Text>
          <Text style={styles.muted}>
            {created.location} · {campusDateLabel(dates[dateIndex], dateIndex)} ·{' '}
            {campusRange(created.start_time, created.end_time)}
          </Text>
          <Text style={styles.body}>
            {live
              ? today
                ? 'It is on the map now.'
                : 'It will show on the map on the day it happens.'
              : 'An admin needs to approve it before it shows on the map. You can check its status on your Profile tab.'}
          </Text>
        </View>
        {live && today ? <Button label="See it on the map" onPress={onViewMap} /> : null}
        <Button
          label="Create another event"
          secondary={live && today}
          onPress={() => {
            setCreated(null);
            setRepeat(noRepeat);
            setTitle('');
            setDescription('');
            setRoom('');
            setStartText('');
            setEndText('');
          }}
        />
        <Pressable onPress={onClose}>
          <Text style={styles.link}>Done</Text>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Header title="New event" onClose={onClose} />
        <Text style={styles.intro}>
          {user?.is_admin
            ? 'You are an admin, so your event is published right away.'
            : 'An admin reviews new events before they appear on the map.'}
        </Text>

        <Field label="TITLE" value={title} onChangeText={setTitle} placeholder="Biotech coffee chat" maxLength={200} />

        <Label text="LOCATION" />
        {buildings == null ? (
          <ActivityIndicator color={colors.ink} style={styles.loading} />
        ) : (
          <Chips
            options={[...new Set([...buildings.map(b=>b.name),'College Green','Locust Walk','Penn Park','Other location'])]}
            selected={building}
            onSelect={setBuilding}
          />
        )}
        {building==='Other location' && <Field label="CUSTOM LOCATION" value={customLocation} onChangeText={setCustomLocation} placeholder="Enter a place or address" maxLength={160}/>}
        <Field
          label="ROOM / MEETING POINT (OPTIONAL)"
          value={room}
          onChangeText={setRoom}
          placeholder="Room 217"
          maxLength={60}
        />

        <Label text="CATEGORY" />
        <Chips options={categories} selected={category} onSelect={setCategory} />

        <Label text="DAY" />
        <Chips
          options={dates.map((date, index) => campusDateLabel(date, index))}
          selected={campusDateLabel(dates[dateIndex], dateIndex)}
          onSelect={(label) => setDateIndex(dates.findIndex((date, index) => campusDateLabel(date, index) === label))}
        />

        <View style={styles.timeRow}>
          <View style={styles.flex}>
            <Field label="STARTS" value={startText} onChangeText={setStartText} placeholder="2:30 PM" autoCapitalize="none" />
          </View>
          <View style={styles.flex}>
            <Field label="ENDS" value={endText} onChangeText={setEndText} placeholder="3:30 PM" autoCapitalize="none" />
          </View>
        </View>
        <Text style={styles.hint}>Philadelphia time.</Text>
        <RepeatFields value={repeat} onChange={setRepeat}/>

        <Field
          label="DESCRIPTION"
          value={description}
          onChangeText={setDescription}
          placeholder="What should people know before they come?"
          multiline
          style={styles.multiline}
        />

        <Field label="EXTERNAL RSVP LINK (OPTIONAL)" value={registrationUrl} onChangeText={setRegistrationUrl} placeholder="https://..." autoCapitalize="none" />
        <View style={{flexDirection: "row", alignItems: "center", gap: 12}}><Text style={{flex: 1, color: colors.ink}}>I am the speaker and allow students to message me</Text><Switch value={speakerMessages} onValueChange={setSpeakerMessages}/></View>
        {error ? (
          <View style={styles.error}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Button
          label={user?.is_admin ? 'Publish event' : 'Submit for approval'}
          busy={submitting}
          onPress={submit}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Header({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onClose} style={styles.back} hitSlop={8}>
        <Text style={styles.backMark}>←</Text>
      </Pressable>
      <Text style={styles.title}>{title}</Text>
    </View>
  );
}

function Label({ text }: { text: string }) {
  return <Text style={styles.label}>{text}</Text>;
}

function Field({ label, style, ...input }: { label: string } & ComponentProps<typeof TextInput>) {
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <Label text={label} />
      <TextInput
        {...input}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={colors.faint}
        style={[styles.input, focused && styles.inputFocused, style]}
      />
    </View>
  );
}

function Chips<T extends string>({
  options,
  selected,
  onSelect,
}: {
  options: readonly T[];
  selected: string | null;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={styles.chips}>
      {options.map((option) => {
        const on = option === selected;
        return (
          <Pressable key={option} onPress={() => onSelect(option)} style={[styles.chip, on && styles.chipOn]}>
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Button({
  label,
  onPress,
  busy = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.buttonSecondary,
        (pressed || busy) && styles.buttonPressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.white} />
      ) : (
        <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 32 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backMark: { fontSize: 18, color: colors.ink, marginTop: -2 },
  title: { fontSize: 34, color: colors.ink, fontFamily: 'Georgia' },
  intro: { marginTop: 10, color: colors.muted, lineHeight: 20 },
  label: { marginTop: 18, marginBottom: 6, fontSize: 11, letterSpacing: 0.8, color: colors.muted },
  loading: { alignSelf: 'flex-start', marginVertical: 6 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.ink,
  },
  inputFocused: { borderColor: colors.ink },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 7,
    backgroundColor: colors.white,
  },
  chipOn: { backgroundColor: colors.black },
  chipText: { fontSize: 14, color: colors.ink },
  chipTextOn: { color: colors.white },
  timeRow: { flexDirection: 'row', gap: 12 },
  hint: { marginTop: 6, fontSize: 12, color: colors.faint },
  error: { marginTop: 16, backgroundColor: colors.dangerBg, borderRadius: 12, padding: 12 },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  button: {
    marginTop: 18,
    backgroundColor: colors.orange,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingVertical: 15,
    alignItems: 'center',
  },
  buttonSecondary: { backgroundColor: colors.white },
  buttonPressed: { opacity: 0.8 },
  buttonText: { color: colors.white, fontSize: 16 },
  buttonTextSecondary: { color: colors.ink },
  card: { marginTop: 18, borderWidth: 1.5, borderColor: colors.ink, borderRadius: 16, padding: 16 },
  liveCard: { backgroundColor: colors.greenCard },
  pendingCard: { backgroundColor: colors.yellowBg },
  badge: { fontSize: 11, letterSpacing: 0.8, color: colors.ink },
  cardTitle: { marginTop: 6, fontSize: 22, color: colors.ink, fontFamily: 'Georgia' },
  muted: { marginTop: 4, color: colors.muted },
  body: { marginTop: 10, color: colors.ink, lineHeight: 20 },
  link: { marginTop: 16, textAlign: 'center', color: colors.ink, textDecorationLine: 'underline' },
});
