import { createContext, useContext } from "react";

// Shared primitives keep the exercise pages on the same spacing, focus and button scale.
export function Card({ title, children }) {
  return (
    <section className="practice-card stack">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

export function Field({ label, children, error }) {
  return (
    <label className="field">
      <span className="muted">{label}</span>
      {children}
      {error && <span className="error" role="alert">{error}</span>}
    </label>
  );
}

export function Button({ primary = false, ...props }) {
  return <button type="button" className={primary ? "ui-btn primary" : "ui-btn"} {...props} />;
}

export function Empty({ children }) {
  return <p className="empty">{children}</p>;
}

export const ExerciseContext = createContext({});
export const useExercise = () => useContext(ExerciseContext);
