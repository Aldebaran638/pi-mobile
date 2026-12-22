import { useEffect, useState } from "react";
import BookmarksExercise from "./exercise/bookmarks/App.jsx";
import SignupExercise from "./exercise/signup/App.jsx";
import TripExercise from "./exercise/trip/App.jsx";

const exercises = { bookmarks: BookmarksExercise, signup: SignupExercise, trip: TripExercise };
const titles = { bookmarks: "书签", signup: "报名", trip: "行程" };

function current() {
  const name = location.hash.replace(/^#\/?/, "").split("?")[0];
  return name in exercises ? name : "bookmarks";
}

export default function App() {
  const [name, setName] = useState(current);
  useEffect(() => {
    const onHash = () => setName(current());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  const Exercise = exercises[name];
  return (
    <main className="practice">
      <header>
        <h1>前端练习</h1>
        <nav className="nav" aria-label="练习">
          {Object.keys(exercises).map((id) => (
            <a key={id} href={`#/${id}`} aria-current={id === name ? "page" : undefined}>{titles[id]}</a>
          ))}
        </nav>
      </header>
      <Exercise />
    </main>
  );
}
