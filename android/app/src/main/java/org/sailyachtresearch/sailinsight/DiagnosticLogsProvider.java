package org.sailyachtresearch.sailinsight;

import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;

import java.io.File;
import java.io.FileDescriptor;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.Objects;
import java.util.regex.Pattern;

/** Makes the existing diagnostics folder readable through Android's system file picker only. */
public final class DiagnosticLogsProvider extends DocumentsProvider {
    private static final String ROOT_ID = "diagnostics";
    private static final String LOG_DIR = "sail-insight-logs";
    private static final String MIME_TYPE = "text/plain";
    // Match the file names written and pruned by PersistentLog.ts.
    private static final Pattern LOG_NAME =
        Pattern.compile("sail-insight-[0-9]{4}-[0-9]{2}-[0-9]{2}(?:-[0-9]{6})?\\.log");

    private static final String[] ROOT_COLUMNS = {
        Root.COLUMN_ROOT_ID, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_TITLE, Root.COLUMN_FLAGS,
        Root.COLUMN_MIME_TYPES, Root.COLUMN_ICON
    };
    private static final String[] DOCUMENT_COLUMNS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_FLAGS, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED
    };

    @Override public boolean onCreate() {
        return true;
    }

    private Context context() {
        return Objects.requireNonNull(getContext());
    }

    private File directory() throws IOException {
        // Mirror RNFS's ExternalDirectoryPath / DocumentDirectoryPath choice without moving files.
        File external = context().getExternalFilesDir(null);
        File base = external != null ? external : context().getFilesDir();
        File dir = new File(base.getCanonicalFile(), LOG_DIR);
        if (!dir.equals(dir.getCanonicalFile())) throw new FileNotFoundException(LOG_DIR);
        return dir;
    }

    private File resolve(String id) throws FileNotFoundException {
        if (id == null || !LOG_NAME.matcher(id).matches()) throw new FileNotFoundException();
        try {
            File file = new File(directory(), id);
            if (file.equals(file.getCanonicalFile()) && file.isFile()) return file;
        } catch (IOException ignored) {
            // An inaccessible or vanished log is not exposed as a document.
        }
        throw new FileNotFoundException(id);
    }

    @Override public Cursor queryRoots(String[] projection) {
        MatrixCursor cursor = new MatrixCursor(projection == null ? ROOT_COLUMNS : projection);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String column : cursor.getColumnNames()) {
            switch (column) {
                case Root.COLUMN_ROOT_ID:
                case Root.COLUMN_DOCUMENT_ID: row.add(ROOT_ID); break;
                case Root.COLUMN_TITLE: row.add(context().getString(R.string.app_name)); break;
                case Root.COLUMN_FLAGS: row.add(Root.FLAG_LOCAL_ONLY); break;
                case Root.COLUMN_MIME_TYPES: row.add(MIME_TYPE); break;
                case Root.COLUMN_ICON: row.add(R.mipmap.ic_launcher); break;
                default: row.add(null);
            }
        }
        return cursor;
    }

    private void addDocument(MatrixCursor cursor, String id, File file) {
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String column : cursor.getColumnNames()) {
            switch (column) {
                case Document.COLUMN_DOCUMENT_ID: row.add(id); break;
                case Document.COLUMN_DISPLAY_NAME:
                    row.add(ROOT_ID.equals(id) ? context().getString(R.string.app_name) : id);
                    break;
                case Document.COLUMN_MIME_TYPE: row.add(file == null ? Document.MIME_TYPE_DIR : MIME_TYPE); break;
                case Document.COLUMN_FLAGS: row.add(0); break;
                case Document.COLUMN_SIZE: row.add(file == null ? null : file.length()); break;
                case Document.COLUMN_LAST_MODIFIED: row.add(file == null ? null : file.lastModified()); break;
                default: row.add(null);
            }
        }
    }

    @Override public Cursor queryDocument(String documentId, String[] projection) throws FileNotFoundException {
        File file = ROOT_ID.equals(documentId) || LOG_DIR.equals(documentId) ? null : resolve(documentId);
        MatrixCursor cursor = new MatrixCursor(projection == null ? DOCUMENT_COLUMNS : projection);
        addDocument(cursor, documentId, file);
        return cursor;
    }

    @Override public Cursor queryChildDocuments(String parentId, String[] projection, String sortOrder)
        throws FileNotFoundException {
        MatrixCursor cursor = new MatrixCursor(projection == null ? DOCUMENT_COLUMNS : projection);
        if (ROOT_ID.equals(parentId)) {
            addDocument(cursor, LOG_DIR, null);
        } else if (LOG_DIR.equals(parentId)) {
            File[] files;
            try {
                files = directory().listFiles();
            } catch (IOException ignored) {
                files = null;
            }
            if (files != null) {
                for (File entry : files) {
                    try {
                        addDocument(cursor, entry.getName(), resolve(entry.getName()));
                    } catch (FileNotFoundException ignored) {
                        // Only regular, owned files in this folder are visible.
                    }
                }
            }
        } else {
            cursor.close();
            throw new FileNotFoundException();
        }
        return cursor;
    }

    @Override public ParcelFileDescriptor openDocument(String documentId, String mode, CancellationSignal signal)
        throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Logs are read-only");
        if (signal != null) signal.throwIfCanceled();
        File file = resolve(documentId);
        FileDescriptor descriptor = null;
        try {
            descriptor = Os.open(file.getPath(), OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW
                | OsConstants.O_NONBLOCK | OsConstants.O_CLOEXEC, 0);
            StructStat opened = Os.fstat(descriptor);
            // Reject a rotated or replaced path, including a directory swap while opening.
            StructStat current = Os.lstat(file.getPath());
            if (!OsConstants.S_ISREG(opened.st_mode) || opened.st_dev != current.st_dev
                || opened.st_ino != current.st_ino || !file.equals(resolve(documentId))) {
                throw new FileNotFoundException(documentId);
            }
            return ParcelFileDescriptor.dup(descriptor);
        } catch (ErrnoException | IOException error) {
            FileNotFoundException failure = new FileNotFoundException(documentId);
            failure.initCause(error);
            throw failure;
        } finally {
            if (descriptor != null) {
                try { Os.close(descriptor); } catch (ErrnoException ignored) { }
            }
        }
    }
}
