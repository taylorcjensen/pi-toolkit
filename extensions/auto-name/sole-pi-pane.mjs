export function isLiveSolePiPane(manual, paneIds, processExists) {
	return typeof manual?.paneId === "string"
		&& Number.isSafeInteger(manual.pid)
		&& manual.pid > 0
		&& paneIds === manual.paneId
		&& processExists(manual.pid);
}
