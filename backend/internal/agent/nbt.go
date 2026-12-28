package agent

import (
	"bufio"
	"compress/gzip"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"os"
)

// A small read-only NBT reader for player files. Compounds become map[string]any, lists and
// number arrays []any, whole numbers int64, decimals float64 and text string.

const nbtMaxBytes = 32 << 20

type nbtReader struct {
	r     *bufio.Reader
	depth int
}

// readNBTFile reads one gzip-compressed NBT file that must be a regular file, never a link.
func readNBTFile(path string) (map[string]any, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("not a regular file")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	defer gz.Close()
	rd := &nbtReader{r: bufio.NewReader(io.LimitReader(gz, nbtMaxBytes))}
	tag, err := rd.r.ReadByte()
	if err != nil || tag != 10 {
		return nil, errors.New("not a player file")
	}
	if _, err := rd.text(); err != nil {
		return nil, err
	}
	v, err := rd.value(10)
	if err != nil {
		return nil, err
	}
	root, _ := v.(map[string]any)
	return root, nil
}

func (n *nbtReader) text() (string, error) {
	var size uint16
	if err := binary.Read(n.r, binary.BigEndian, &size); err != nil {
		return "", err
	}
	buf := make([]byte, size)
	if _, err := io.ReadFull(n.r, buf); err != nil {
		return "", err
	}
	return string(buf), nil
}

func (n *nbtReader) length() (int, error) {
	var size int32
	if err := binary.Read(n.r, binary.BigEndian, &size); err != nil {
		return 0, err
	}
	if size < 0 || size > 1<<22 {
		return 0, errors.New("bad nbt length")
	}
	return int(size), nil
}

func (n *nbtReader) value(tag byte) (any, error) {
	switch tag {
	case 1:
		b, err := n.r.ReadByte()
		return int64(int8(b)), err
	case 2:
		var v int16
		err := binary.Read(n.r, binary.BigEndian, &v)
		return int64(v), err
	case 3:
		var v int32
		err := binary.Read(n.r, binary.BigEndian, &v)
		return int64(v), err
	case 4:
		var v int64
		err := binary.Read(n.r, binary.BigEndian, &v)
		return v, err
	case 5:
		var v uint32
		err := binary.Read(n.r, binary.BigEndian, &v)
		return float64(math.Float32frombits(v)), err
	case 6:
		var v uint64
		err := binary.Read(n.r, binary.BigEndian, &v)
		return math.Float64frombits(v), err
	case 8:
		return n.text()
	case 7, 11, 12:
		size, err := n.length()
		if err != nil {
			return nil, err
		}
		elem := map[byte]byte{7: 1, 11: 3, 12: 4}[tag]
		out := make([]any, 0, min(size, 4096))
		for i := 0; i < size; i++ {
			v, err := n.value(elem)
			if err != nil {
				return nil, err
			}
			out = append(out, v)
		}
		return out, nil
	case 9:
		elem, err := n.r.ReadByte()
		if err != nil {
			return nil, err
		}
		size, err := n.length()
		if err != nil {
			return nil, err
		}
		if elem == 0 && size > 0 {
			return nil, errors.New("bad nbt list")
		}
		n.depth++
		defer func() { n.depth-- }()
		if n.depth > 64 {
			return nil, errors.New("nbt too deep")
		}
		out := make([]any, 0, min(size, 4096))
		for i := 0; i < size; i++ {
			v, err := n.value(elem)
			if err != nil {
				return nil, err
			}
			out = append(out, v)
		}
		return out, nil
	case 10:
		n.depth++
		defer func() { n.depth-- }()
		if n.depth > 64 {
			return nil, errors.New("nbt too deep")
		}
		out := map[string]any{}
		for {
			t, err := n.r.ReadByte()
			if err != nil {
				return nil, err
			}
			if t == 0 {
				return out, nil
			}
			name, err := n.text()
			if err != nil {
				return nil, err
			}
			v, err := n.value(t)
			if err != nil {
				return nil, err
			}
			out[name] = v
		}
	}
	return nil, errors.New("unknown nbt tag")
}

func nbtMap(v any) map[string]any { m, _ := v.(map[string]any); return m }
func nbtList(v any) []any         { l, _ := v.([]any); return l }
func nbtText(v any) string        { s, _ := v.(string); return s }

func nbtNum(v any) (float64, bool) {
	switch n := v.(type) {
	case int64:
		return float64(n), true
	case float64:
		return n, true
	}
	return 0, false
}

func nbtInt(v any) int64 {
	n, _ := nbtNum(v)
	return int64(n)
}
