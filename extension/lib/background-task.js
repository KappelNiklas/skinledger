/** Lässt background.js etwas erledigen, was nur dort geht. Siehe TASKS. */
export async function backgroundTask(task) {
  const { result, error } = await chrome.runtime.sendMessage({ to: "background", task });
  if (error) throw new Error(error);
  return result;
}
