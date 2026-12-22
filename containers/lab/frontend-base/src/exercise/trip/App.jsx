import { Card } from "../../components/Primitives.jsx";
import { trips } from "./data.js";

// Starter entry for the itinerary exercise. Replace the placeholder with the requested UI.
export default function TripExercise() {
  return (
    <Card title="行程">
      <ol>{trips.map((item) => <li key={item.id}>第 {item.day} 天 {item.time} · {item.place}</li>)}</ol>
    </Card>
  );
}
