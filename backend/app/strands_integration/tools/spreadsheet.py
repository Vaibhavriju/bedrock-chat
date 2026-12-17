"""Read-only spreadsheet analysis scoped to attachments in this conversation."""

import csv
import io
import json
import sqlite3
import time
import zipfile
from contextlib import contextmanager
from datetime import date, time as day_time
from functools import lru_cache
from tempfile import TemporaryDirectory
from threading import Event
from xml.etree.ElementTree import ParseError

from app.attachments import (
    max_upload_bytes,
    open_spreadsheet,
    read_manifest,
    read_object,
)
from strands import tool

READ_FUNCTIONS = frozenset("""
    abs avg coalesce count date datetime glob ifnull instr julianday length like lower
    ltrim max min nullif replace round rtrim strftime substr substring sum time total
    trim typeof unixepoch upper row_number rank dense_rank lag lead
    """.split())
MAX_COLUMNS = 256
MAX_CELLS = 2_000_000
MAX_SCAN_ROWS = 250_000
MAX_RESULT_ROWS = 100
MAX_RESULT_TEXT = 20_000


@contextmanager
def open_sheets(name, data):
    if name.lower().endswith(".xlsx"):
        book = open_spreadsheet(data)
        try:
            for sheet in book.worksheets:
                sheet.reset_dimensions()
            yield {sheet.title: sheet.values for sheet in book.worksheets}
        finally:
            book.close()
    else:
        with io.TextIOWrapper(
            io.BytesIO(data), encoding="utf-8-sig", newline=""
        ) as text:
            delimiter = "\t" if name.lower().endswith(".tsv") else ","
            yield {"Data": csv.reader(text, delimiter=delimiter)}


def load_sheet(db, table, rows, check_budget):
    """Keep column positions and original row numbers even when rows are sparse."""
    db.execute(f"CREATE TABLE {table} (row_number INTEGER)")
    batch = []
    width = 0
    count = 0

    def flush():
        if batch:
            placeholders = ",".join("?" for _ in range(width + 1))
            db.executemany(f"INSERT INTO {table} VALUES ({placeholders})", batch)
            batch.clear()

    for row_number, row in enumerate(rows, 1):
        last = len(row)
        while last and row[last - 1] in (None, ""):
            last -= 1
        if last > MAX_COLUMNS:
            raise ValueError(
                "A selected sheet exceeds 256 columns. Export the columns needed."
            )
        check_budget(last)
        if not last:
            continue
        if last > width:
            flush()
            for column in range(width + 1, last + 1):
                db.execute(f"ALTER TABLE {table} ADD COLUMN c{column}")
            width = last
        values = [
            value.isoformat() if isinstance(value, (date, day_time)) else value
            for value in row[:last]
        ]
        batch.append((row_number, *values, *([None] * (width - last))))
        count += 1
        if len(batch) == 500:
            flush()
    flush()
    return count


def query_workbook(name, raw, selected_tables, sql, cancelled=None):
    if not 0 < len(set(selected_tables)) <= 4 or len(selected_tables) > 4:
        raise ValueError("Select one to four sheets per query.")
    if not sql.strip() or len(sql) > 8_000:
        raise ValueError("Use a read-only SELECT query up to 8,000 characters.")
    deadline = time.monotonic() + 20
    cells = 0
    rows = 0

    def interrupted():
        return time.monotonic() >= deadline or (
            cancelled is not None and cancelled.is_set()
        )

    def check_budget(width):
        nonlocal cells, rows
        cells += width
        rows += 1
        if interrupted() or cells > MAX_CELLS or rows > MAX_SCAN_ROWS:
            raise ValueError(
                "The selected sheets exceed the processing budget. Query fewer sheets or export a smaller range."
            )

    with TemporaryDirectory(prefix="chat-workbook-") as directory, open_sheets(
        name, raw
    ) as sheets:
        sources = {
            f"sheet_{i}": (title, rows)
            for i, (title, rows) in enumerate(sheets.items(), 1)
        }
        if not set(selected_tables) <= sources.keys():
            raise ValueError("Use the sheet IDs returned by inspect_spreadsheet.")
        db = sqlite3.connect(f"{directory}/analysis.sqlite")
        try:
            db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 1_000_000)
            db.setlimit(sqlite3.SQLITE_LIMIT_COLUMN, 512)
            db.execute("PRAGMA max_page_count = 16384")
            db.execute("PRAGMA temp_store = FILE")
            counts = {
                table: load_sheet(db, table, sources[table][1], check_budget)
                for table in dict.fromkeys(selected_tables)
            }
            db.commit()
            db.execute("PRAGMA query_only = ON")

            def authorize(action, arg1, arg2, database, _source):
                if action in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_RECURSIVE):
                    return sqlite3.SQLITE_OK
                if (
                    action == sqlite3.SQLITE_READ
                    and database == "main"
                    and arg1 in counts
                ):
                    return sqlite3.SQLITE_OK
                if action == sqlite3.SQLITE_FUNCTION and arg2 in READ_FUNCTIONS:
                    return sqlite3.SQLITE_OK
                return sqlite3.SQLITE_DENY

            db.set_authorizer(authorize)
            db.set_progress_handler(interrupted, 1_000)
            query = db.execute(sql)
            if query.description is None:
                raise ValueError("Only SELECT results are supported.")
            columns = [column[0] for column in query.description]
            result = []
            result_size = len(json.dumps(columns))
            limited = False
            for row in query:
                if len(result) == MAX_RESULT_ROWS:
                    limited = True
                    break
                size = len(json.dumps(row))
                if result_size + size > MAX_RESULT_TEXT:
                    limited = True
                    break
                result.append(row)
                result_size += size
            return {
                "sheet_row_counts": counts,
                "columns": columns,
                "rows": result,
                "result_limited": limited,
            }
        finally:
            db.close()


def create_spreadsheet_tools(user_id, files, cancelled: Event | None):
    """Resolve only the specific server-side attachment keys bound by chat."""

    @lru_cache(maxsize=1)
    def get_workbook(file_id):
        key = files.get(file_id)
        if key is None:
            raise ValueError("Choose a file ID from the conversation attachments.")
        meta = read_manifest(key, user_id)
        name = meta["filename"]
        raw = read_object(
            key.removesuffix("manifest.json") + "raw", max_upload_bytes(name)
        )
        return name, raw

    @tool
    def inspect_spreadsheet(file_id: str, start_sheet: int = 1) -> str:
        """Find sheets and read their first eight rows to identify headings.

        Args:
            file_id: Spreadsheet ID in the conversation, for example workbook_1.
            start_sheet: First sheet number to inspect. Use next_sheet from the result to continue.
        """
        try:
            if start_sheet < 1:
                raise ValueError("Start at sheet 1 or later.")
            name, raw = get_workbook(file_id)
            with open_sheets(name, raw) as sheets:
                result = []
                size = 0
                for i, (title, rows) in enumerate(sheets.items(), 1):
                    if i < start_sheet:
                        continue
                    entry = {"table": f"sheet_{i}", "title": title, "preview": []}
                    for n, row in enumerate(rows, 1):
                        if n > 8:
                            break
                        cells = {
                            f"c{column}": str(value)[:120]
                            for column, value in enumerate(row[:48], 1)
                            if value not in (None, "")
                        }
                        if cells:
                            entry["preview"].append({"row_number": n, **cells})
                    entry_size = len(json.dumps(entry))
                    if size + entry_size > MAX_RESULT_TEXT:
                        if result:
                            break
                        # Wide rows still get a column-position sample.
                        entry["preview"] = entry["preview"][:2]
                        entry_size = len(json.dumps(entry))
                    result.append(entry)
                    size += entry_size
                    if len(result) == 10:
                        break
                end_sheet = start_sheet + len(result)
                return json.dumps(
                    {
                        "sheets": result,
                        "total_sheets": len(sheets),
                        "next_sheet": end_sheet if end_sheet <= len(sheets) else None,
                    }
                )
        except (ValueError, KeyError, zipfile.BadZipFile, ParseError, csv.Error) as exc:
            return json.dumps({"error": str(exc)})

    @tool
    def query_spreadsheet(file_id: str, sheets: list[str], sql: str) -> str:
        """Calculate against the full saved values in selected sheets using SQLite SELECT.

        Args:
            file_id: Spreadsheet ID supplied in chat, for example workbook_1.
            sheets: Up to four table IDs from inspect_spreadsheet, e.g. ["sheet_1"].
            sql: One read-only query. Columns are c1, c2, etc. and row_number.
                Filter out headings by row_number. Use aggregate functions for
                totals over all rows and JOIN to reconcile sheets in the same workbook.
                CSV values are text; cast numeric columns before comparing them.
                For joins on normalized values, use MATERIALIZED CTEs to avoid
                recomputing those values for each row pair.
        """
        try:
            name, raw = get_workbook(file_id)
            return json.dumps(query_workbook(name, raw, sheets, sql, cancelled))
        except (
            ValueError,
            KeyError,
            zipfile.BadZipFile,
            ParseError,
            csv.Error,
            sqlite3.Error,
        ) as exc:
            return json.dumps({"error": str(exc)})

    return [inspect_spreadsheet, query_spreadsheet]
