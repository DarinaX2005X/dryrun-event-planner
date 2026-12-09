import type { EventInputDraft } from "./domain";
import { addDays } from "./tools/dates";

export interface Sample {
  id: string;
  label: string;
  hint: string;
  build: (today: string) => EventInputDraft;
}

/** One-click briefs. Dates are relative to today so they always lie ahead. */
export const SAMPLES: Sample[] = [
  {
    id: "wedding",
    label: "Garden wedding, 150 guests",
    hint: "Six weeks out, kids and dietary needs",
    build: (today) => ({
      eventType: "wedding",
      title: "Priya and Sam's wedding",
      date: addDays(today, 42),
      startTime: "16:00",
      budget: 24000,
      currency: "USD",
      guests: 150,
      city: "Austin",
      notes: "Ceremony in the garden, dinner inside. Grandparents need seats close to the front.",
      constraints: { dietary: true, accessibility: false, kids: true, outdoor: false },
    }),
  },
  {
    id: "conference",
    label: "Tech conference, 300 people",
    hint: "Ten weeks out, step-free venue needed",
    build: (today) => ({
      eventType: "conference",
      title: "Northline Dev Day",
      date: addDays(today, 70),
      startTime: "09:30",
      budget: 48000,
      currency: "EUR",
      guests: 300,
      city: "Berlin",
      notes: "Single track, 8 speakers, livestream for remote attendees.",
      constraints: { dietary: true, accessibility: true, kids: false, outdoor: false },
    }),
  },
  {
    id: "birthday",
    label: "Rooftop birthday next week",
    hint: "Nine days out, outdoors, tight money",
    build: (today) => ({
      eventType: "birthday",
      title: "Maya turns 30",
      date: addDays(today, 9),
      startTime: "19:00",
      budget: 60000,
      currency: "INR",
      guests: 25,
      city: "Bengaluru",
      notes: "Rooftop terrace, live acoustic set if money allows.",
      constraints: { dietary: false, accessibility: false, kids: false, outdoor: true },
    }),
  },
  {
    id: "meetup",
    label: "Meetup on a shoestring",
    hint: "80 people, 600 dollars",
    build: (today) => ({
      eventType: "meetup",
      title: "JS Night #12",
      date: addDays(today, 21),
      startTime: "18:30",
      budget: 600,
      currency: "USD",
      guests: 80,
      city: "",
      notes: "",
      constraints: { dietary: true, accessibility: false, kids: false, outdoor: false },
    }),
  },
];
