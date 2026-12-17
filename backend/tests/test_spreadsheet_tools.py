import io
import sqlite3

from openpyxl import Workbook
import pytest

from app.strands_integration.tools.spreadsheet import query_workbook


def test_spreadsheet_query_reconciles_all_rows_across_selected_sheets():
    workbook = Workbook(write_only=True)
    invoices = workbook.create_sheet("Invoices")
    invoices.append(["Device", "Charge"])
    for i in range(1_000):
        invoices.append([f"device-{i}", 12.5])
    eligible = workbook.create_sheet("Eligible")
    eligible.append(["Device"])
    for i in range(900):
        eligible.append([f"device-{i}"])
    output = io.BytesIO()
    workbook.save(output)

    result = query_workbook(
        "bill.xlsx",
        output.getvalue(),
        ["sheet_1", "sheet_2"],
        """SELECT COUNT(*), SUM(i.c2)
        FROM sheet_1 AS i LEFT JOIN sheet_2 AS e ON i.c1 = e.c1
        WHERE i.row_number > 1 AND e.c1 IS NULL""",
    )
    assert result["sheet_row_counts"] == {"sheet_1": 1001, "sheet_2": 901}
    assert result["rows"] == [(100, 1_250.0)]
    assert not result["result_limited"]


def test_read_only_and_result_budget_keep_large_csv_out_of_the_prompt():
    csv_file = b"name,quantity\n" + b"stock,5\n" * 300
    with pytest.raises(sqlite3.DatabaseError):
        query_workbook("stock.csv", csv_file, ["sheet_1"], "DELETE FROM sheet_1")
    result = query_workbook("stock.csv", csv_file, ["sheet_1"], "SELECT * FROM sheet_1")
    assert result["sheet_row_counts"]["sheet_1"] == 301
    assert len(result["rows"]) == 100
    assert result["result_limited"]
