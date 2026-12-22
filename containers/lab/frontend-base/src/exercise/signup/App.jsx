import { Card } from "../../components/Primitives.jsx";
import { workshop } from "./data.js";

// Starter entry for the signup exercise. Replace the placeholder with the requested UI.
export default function SignupExercise() {
  return (
    <Card title="报名">
      <p>总名额 {workshop.capacity} · 已报 {workshop.bookedByOthers}</p>
    </Card>
  );
}
