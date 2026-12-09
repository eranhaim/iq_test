import { useI18n } from "../../i18n/I18nProvider";
import { CATEGORIES, GAME_CATEGORY, GAME_ORDER, GAME_TEXT, WORKOUT_TEXT } from "../../premium/content";

// Day 1 of the workout plan (server/src/games/workouts.js).
const DAY_ONE = ["lightTrail", "launchOrder", "dockScan"];

/** What premium membership includes: the training games as they exist. */
export default function Training() {
  const { t } = useI18n();
  const category = (id) => {
    const c = CATEGORIES.find((x) => x.id === GAME_CATEGORY[id]);
    return t(`category.${c.id}`, c.en);
  };

  return (
    <section className="content-section container training-wrap">
      <div className="training-copy">
        <h2>{t("training.title2", "Premium: seven short training games.")}</h2>
        <p>
          {t(
            "training.subtitle2",
            "Memory, attention, logic, numbers and reaction tasks, each with five levels. A daily workout picks three, and your progress is kept game by game.",
          )}
        </p>
        <ul className="check-list compact">
          {GAME_ORDER.map((id) => (
            <li key={id}>
              {t(`game.${id}.name`, GAME_TEXT[id].name)} · {category(id)}
            </li>
          ))}
        </ul>
        <p className="fine-print">
          {t(
            "training.limit",
            "Game scores show how you do in each game. Getting better at a game doesn't mean your IQ or general cognitive ability has changed.",
          )}
        </p>
      </div>
      <div className="training-panel">
        <div className="panel-heading">
          {t("training.panel2", "Day 1 workout")} · {t("workout.day1.focus", WORKOUT_TEXT[1].focus)}
        </div>
        <ul className="session-list">
          {DAY_ONE.map((id, i) => (
            <li key={id}>
              <span className={`session-badge${i === 1 ? " alt" : i === 2 ? " soft" : ""}`}></span>
              <div>
                <strong>{t(`game.${id}.name`, GAME_TEXT[id].name)}</strong>
                <small>{category(id)}</small>
              </div>
            </li>
          ))}
        </ul>
        <p>{t("training.duration", "About 5–7 minutes in all.")}</p>
      </div>
    </section>
  );
}
