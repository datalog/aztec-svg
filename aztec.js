/**
	ISO/IEC 24778:2024
	https://github.com/datalog/aztec-svg
	under MIT license
	# aztec.js has no dependencies
	Copyright (c) 2026 Constantine
*/

'use strict';

function AztecCode( Q ) {

	var
	 isArray = Array.isArray
	,q = isString( Q ) || isArray( Q ) ? { msg: Q } : Q || {}
	,FNC1 = -1
	,GS = -2
	,ECI = 256
	,MAX_INPUT = 7569 /* 32 full layers at 5% ecc fit 1577 12-bit data words; punctuation pairs take 5 bits */

	,MODES = [ /* keep upper first; other modes can be removed or reordered */
		 { name: 'UPPER', width: 5, binary: true
		 , codes: '\x00 ABCDEFGHIJKLMNOPQRSTUVWXYZ'
		 , latches: { LOWER: [ 30, 5, 14, 4 ], MIXED: [ 29, 5 ], PUNCT: [ 31, 5 ], DIGIT: [ 14, 4 ] }
		 , shifts: { LOWER: [ 28, 5 ], DIGIT: [ 15, 4 ] }
		 ,byteShift: [ 31, 5 ], lengthWidth: 5, extendedWidth: 11, byteWidth: 8
		 ,flagShift: 0, flag: [ 0, 5 ], flagLengthWidth: 3, digitStart: 2, digitWidth: 4
		 ,saPrefix: [ 29, 5, 29, 5 ], saFirst: 2, saWidth: 5
		 }
		,{ name: 'LOWER', width: 5, binary: true
		 , codes: '\x00 abcdefghijklmnopqrstuvwxyz'
		 , latches: { UPPER: [ 28, 5 ], MIXED: [ 28, 5 ] }
		 }
		,{ name: 'MIXED', width: 5, binary: true
		 , codes: '\x00 \x01\x02\x03\x04\x05\x06\x07\x08\t\n\x0b\x0c\r\x1b\x1c\x1d\x1e\x1f@\\^_`|~\x7f'
		 , latches: { UPPER: [ 29, 5 ], LOWER: [ 29, 5 ] }
		 }
		,{ name: 'PUNCT', width: 5
		 , codes: '\x00\r\x00\x00\x00\x00!"#$%&\'()*+,-./:;<=>?[]{}'
		 , flagDirect: true, pairStart: 2
		 , pairs: [ '\r\n', '. ', ', ', ': ' ]
		 , latches: { MIXED: [ 30, 5 ] }
		 , shifts: { UPPER: [ 0, 5 ], LOWER: [ 0, 5 ], MIXED: [ 0, 5 ], DIGIT: [ 0, 4 ] }
		 }
		,{ name: 'DIGIT', width: 4
		 , codes: '\x00 0123456789,.'
		 , latches: { UPPER: [ 30, 5 ], LOWER: [ 30, 5 ] }
		 }
	]
	,upper = MODES[ 0 ]
	,shortMax = ( 1 << upper.lengthWidth ) - 1
	,shortCost = bitCount( upper.byteShift ) + upper.lengthWidth
	,paths = latchPaths()
	,smallVersions = [ -1, -2, 1, -3, 2, -4, 3 ] /* smallest first, compact first on ties */
	,polynomial = [ 0x13, 0x43, 0x12d, 0x409, 0x1069 ];

	function bitCount( pairs ) {

		var count = 0 ,i = pairs.length >> 1;
		while( i-- ) count += pairs[ 2 * i + 1 ];
		return count;
	}

	function latchPaths() {

		var result = [] ,count = MODES.length ,from = count ,to ,via ,row ,first ,next;
		while( from-- ) {
			row = result[ from ] = [];
			to = count;
			while( to-- )
				row[ to ] = to === from ? [] : MODES[ to ].latches[ MODES[ from ].name ];
		}
		for( via = 0; via < count; via++ ) {
			from = count;
			while( from-- ) {
				row = result[ from ];
				if( !( first = row[ via ] ) ) continue;
				to = count;
				while( to-- ) {
					next = result[ via ][ to ];
					if( next && ( !row[ to ] || bitCount( first ) + bitCount( next ) < bitCount( row[ to ] ) ) )
						row[ to ] = first.concat( next );
				}
			}
		}
		return result;
	}

	function append( bits, value, width ) {

		while( width-- ) bits.push( value >> width & 1 );
	}

	function appendPairs( bits, pairs ) {

		for( var i = 0; i < pairs.length; i += 2 ) append( bits, pairs[ i ], pairs[ i + 1 ] );
	}

	function binaryPairs( bits, data, start, end ) {

		var length = end - start;
		appendPairs( bits, upper.byteShift );
		append( bits, shortMax >= length ? length : 0, upper.lengthWidth );
		if( shortMax < length ) append( bits, length - shortMax, upper.extendedWidth );
		while( start < end ) append( bits, data[ start++ ], upper.byteWidth );
	}

	function flagPairs( mode, value ) {

		var digits = FNC1 === value ? '' : String( value - ECI )
		,pairs = mode.flagDirect ? [] : [ upper.flagShift, mode.width ]
		,i;

		pairs = pairs.concat( upper.flag, digits.length, upper.flagLengthWidth );
		for( i = 0; i < digits.length; i++ )
			pairs.push( upper.digitStart + Number( digits.charAt( i ) ), upper.digitWidth );
		return pairs;
	}

	function windowMin( queue, entry, earliest ) { /* find the cheapest binary shift start in the current window */

		var head = queue[ 0 ]; /* index of the first active entry */
		while( head < queue.length && queue[ head ][ 2 ] < earliest ) head++;
		if( entry ) {
			while( queue.length > head && queue[ queue.length - 1 ][ 0 ] >= entry[ 0 ] ) queue.pop();
			queue.push( entry );
		}
		queue[ 0 ] = head;
		return queue[ head ];
	}

	function compactBits( data, bits, finishUpper ) {

		function offer( end, to, cost, from, pairs, code, width, start ) {

			var slot = end * modes + to;
			if( undefined === costs[ slot ] || cost < costs[ slot ] ) {
				costs[ slot ] = cost;
				previous[ slot ] = from;
				steps[ slot ] = width ? pairs.concat( code, width ) : pairs;
				binaryFrom[ slot ] = start;
			}
		}

		var
		 costs = [ 0 ] ,previous = [] ,steps = [] ,binaryFrom = []
		,modes = MODES.length
		,binaryStarts = [] ,shortRuns = [] ,longRuns = []
		,longMax = shortMax + ( 1 << upper.extendedWidth ) - 1
		,at = 0 ,run = 0 ,from ,to ,slot ,mode ,target ,value ,ch ,pair ,latch ,shift ,code ,cost ,starts ,entry ,length ,pairCode;

		for( ; at < data.length; at++ ) {
			value = data[ at ];
			if( FNC1 === value || ECI <= value ) {
				from = modes;
				while( from-- ) {
					slot = at * modes + from;
					if( undefined === costs[ slot ] ) continue;
					latch = flagPairs( MODES[ from ], value );
					offer( at + 1, from, costs[ slot ] + bitCount( latch ), slot, latch );
				}
				binaryStarts = [];
				shortRuns = [];
				longRuns = [];
				run = at + 1;
				continue;
			}

			ch = String.fromCharCode( value );
			pair = 0 <= data[ at + 1 ] && 256 > data[ at + 1 ] ? ch + String.fromCharCode( data[ at + 1 ] ) : '';
			for( from = 0; from < modes; from++ ) {
				slot = at * modes + from;
				if( undefined === costs[ slot ] ) continue;
				mode = MODES[ from ];
				for( to = 0; to < modes; to++ ) {
					target = MODES[ to ];
					latch = paths[ from ][ to ];
					shift = target.shifts && target.shifts[ mode.name ];

					pairCode = target.pairs ? target.pairs.indexOf( pair ) : -1;
					if( 0 <= pairCode ) pairCode += target.pairStart;
					cost = costs[ slot ] + target.width;
					length = 3;
					while( --length ) {
						code = 1 === length ? target.codes.indexOf( ch ) : pairCode;
						if( 0 >= code ) continue;
						if( latch ) offer( at + length, to, cost + bitCount( latch ), slot, latch, code, target.width );
						if( shift ) offer( at + length, from, cost + bitCount( shift ), slot, shift, code, target.width );
					}
				}

				to = mode.binary ? from : 0;
				latch = paths[ from ][ to ];
				cost = costs[ slot ] + bitCount( latch );
				starts = binaryStarts[ to ] || ( binaryStarts[ to ] = [] );
				cost -= upper.byteWidth * at;
				entry = starts[ at - run ];
				if( !entry || cost < entry[ 0 ] ) starts[ at - run ] = [ cost, slot, at ];
			}

			to = binaryStarts.length;
			while( to-- ) {
				if( !( starts = binaryStarts[ to ] ) ) continue;
				cost = upper.byteWidth * ( at + 1 );
				entry = windowMin( shortRuns[ to ] || ( shortRuns[ to ] = [ 1 ] ), starts[ at - run ], at + 1 - shortMax );
				if( entry ) offer( at + 1, to, cost + shortCost + entry[ 0 ], entry[ 1 ], paths[ entry[ 1 ] % modes ][ to ], 0, 0, entry[ 2 ] );
				entry = windowMin( longRuns[ to ] || ( longRuns[ to ] = [ 1 ] ), starts[ at - run - shortMax ], at + 1 - longMax );
				if( entry ) offer( at + 1, to, cost + shortCost + upper.extendedWidth + entry[ 0 ], entry[ 1 ], paths[ entry[ 1 ] % modes ][ to ], 0, 0, entry[ 2 ] );
			}
		}

		var route = [] ,last ,finish ,best = Infinity;
		for( to = 0; to < modes; to++ ) {
			slot = at * modes + to;
			if( undefined === costs[ slot ] ) continue;
			latch = paths[ finishUpper ? to : 0 ][ 0 ];
			cost = costs[ slot ] + bitCount( latch );
			if( cost < best ) best = cost, last = slot, finish = latch;
		}
		for( ; last; last = previous[ last ] ) route.push( last );
		while( route.length ) {
			last = route.pop();
			appendPairs( bits, steps[ last ] );
			if( undefined !== binaryFrom[ last ] ) binaryPairs( bits, data, binaryFrom[ last ], last / modes | 0 );
		}
		appendPairs( bits, finish );
		return bits;
	}

	function isString( value ) {

		return 'string' === typeof value;
	}

	function isNumber( value ) {

		return 'number' === typeof value;
	}

	function isInteger( n ) {

		return isNumber( n ) && n === ( n | 0 );
	}

	function roundUp( n ) { /* error correction word counts fit in a signed 32-bit integer */

		var whole = n | 0;
		return whole + ( whole < n );
	}

	function textBytes( text, eci, data, gs1 ) {

		var i = 0 ,word ,next ,point ,bigEndian = 25 === eci;
		for( ; i < text.length; i++ ) {
			point = word = text.charCodeAt( i );
			next = 0;
			if( 0xd800 <= word && 0xdfff >= word ) {
				next = text.charCodeAt( ++i );
				if( 0xdbff < word || !( 0xdc00 <= next && 0xdfff >= next ) )
					throw new RangeError( 'Text contains an unpaired surrogate.' );
				point = ( ( word - 0xd800 ) << 10 ) + next - 0xdc00 + 0x10000;
			}

			if( gs1 && 29 === point ) data.push( FNC1 );
			else if( 26 === eci ) {
				if( 0x80 > point ) data.push( point );
				else if( 0x800 > point ) data.push( 0xc0 | point >> 6, 0x80 | point & 63 );
				else {
					if( 0x10000 > point ) data.push( 0xe0 | point >> 12 );
					else data.push( 0xf0 | point >> 18, 0x80 | point >> 12 & 63 );
					data.push( 0x80 | point >> 6 & 63, 0x80 | point & 63 );
				}
			} else if( bigEndian || 33 === eci ) {
				data.push( bigEndian ? word >> 8 : word & 255, bigEndian ? word & 255 : word >> 8 );
				if( next ) data.push( bigEndian ? next >> 8 : next & 255, bigEndian ? next & 255 : next >> 8 );
			} else if( 34 === eci ) data.push( 0, point >> 16, point >> 8 & 255, point & 255 );
			else if( 35 === eci ) data.push( point & 255, point >> 8 & 255, point >> 16, 0 );
			else if( ( 1 === eci || 3 === eci || 899 === eci ? 256 : 128 ) > point ) data.push( point );
			else throw new RangeError( 'Text cannot be encoded under ECI ' + eci + '. Supply bytes for this ECI.' );
		}
	}

	function eciValue( eci ) {

		if( !isInteger( eci ) || 0 > eci || 999999 < eci ) throw new RangeError( 'ECI must be a whole number from 0 to 999999.' );
		return eci;
	}

	function piecesOf( msg, esc, parts ) { /* store text as strings and bytes and control codes as numbers */

		var start = 0 ,item ,value ,i
		,command = /\\x([0-9a-f]{2})|\\(\\)|<FNC1>|<GS>|<ECI:(\d{1,6})>/gi;
		if( isArray( msg ) ) {
			for( i = 0; i < msg.length; i++ ) {
				value = msg[ i ];
				if( !isInteger( value ) || 0 > value || 255 < value )
					throw new RangeError( 'Bytes must be whole numbers from 0 to 255.' );
				parts.push( value );
			}
			return;
		}
		if( null == msg ) return;
		if( !isString( msg ) ) throw new TypeError( 'Message must be text or an array of bytes.' );
		if( !esc ) { parts.push( msg ); return; }
		while( ( item = command.exec( msg ) ) ) {
			if( item.index > start ) parts.push( msg.slice( start, item.index ) );
			if( item[ 1 ] ) parts.push( parseInt( item[ 1 ], 16 ) );
			else if( item[ 2 ] ) parts.push( item[ 2 ] );
			else if( item[ 3 ] ) parts.push( ECI + Number( item[ 3 ] ) );
			else parts.push( 4 === item[ 0 ].length ? GS : FNC1 );
			start = command.lastIndex;
		}
		if( start < msg.length ) parts.push( msg.slice( start ) );
	}

	function message( q ) {

		var data = [] ,parts = [] ,eci = 3 ,gs1 = q.gs1 ,input = q.seg ,segment ,part ,i;

		if( null == input ) piecesOf( q.msg, q.esc, parts );
		else {
			if( !isArray( input ) ) throw new TypeError( 'Segments must be an array of message and ECI objects.' );
			for( i = 0; i < input.length; i++ ) {
				if( !( i in input ) ) continue;
				segment = input[ i ];
				if( !segment || 'object' !== typeof segment ) throw new TypeError( 'Each segment needs a message.' );
				if( null != segment.eci ) parts.push( ECI + eciValue( segment.eci ) );
				piecesOf( segment.msg, q.esc, parts );
			}
		}
		if( FNC1 === parts[ 0 ] ) gs1 = true, parts.shift();
		if( gs1 ) data.push( FNC1 );

		if( null != q.eci ) eci = eciValue( q.eci ), data.push( ECI + eci );
		else for( i = 0; i < parts.length; i++ ) {
			part = parts[ i ];
			if( !isString( part ) ) {
				if( ECI <= part ) break;
			} else if( /[^\x00-\xff]/.test( part ) ) {
				eci = 26;
				data.push( ECI + eci );
				break;
			}
		}

		for( i = 0; i < parts.length; i++ ) {
			part = parts[ i ];
			if( isString( part ) ) textBytes( part, eci, data, gs1 );
			else {
				if( ECI <= part ) eci = part - ECI;
				data.push( GS === part ? gs1 ? FNC1 : 29 : part );
			}
		}
		if( MAX_INPUT < data.length ) throw new RangeError( 'Message exceeds Aztec Code capacity.' );
		i = data.length;
		while( ( gs1 ? 1 : 0 ) < i-- ) if( ECI > data[ i ] ) return data;
		throw new RangeError( 'Enter a message.' );
	}

	function structuredPrefix( q ) {

		if( null == q.sap ) return [];

		var
		 index = q.sap.idx ,count = q.sap.cnt ,id = null == q.sap.fid ? '' : q.sap.fid
		,bits = [] ,bytes = [];

		if( !isInteger( count ) || 2 > count || 26 < count || !isInteger( index ) || 1 > index || index > count )
			throw new RangeError( 'Structured Append needs 2 to 26 symbols and an index from 1 to the count.' );
		if( !isString( id ) || 0 <= id.indexOf( ' ' ) )
			throw new RangeError( 'Structured Append ID must have no spaces.' );
		if( MAX_INPUT < id.length ) throw new RangeError( 'Structured Append ID exceeds Aztec Code capacity.' );
		appendPairs( bits, upper.saPrefix ); /* latch to mixed and back to upper to signal structured append */
		if( id ) {
			textBytes( ' ' + id + ' ', 3, bytes );
			compactBits( bytes, bits, true );
		}
		appendPairs( bits, [ upper.saFirst + index - 1, upper.saWidth, upper.saFirst + count - 1, upper.saWidth ] );
		return bits;
	}

	function sizeOf( base, compact ) {

		return compact ? base : base + 1 + 2 * ( ( base / 2 - 1 ) / 15 | 0 );
	}

	function wordSize( layers ) {

		return 2 >= layers ? 6 : 8 >= layers ? 8 : 22 >= layers ? 10 : 12;
	}

	function capacity( compact, layers ) {

		return ( ( compact ? 88 : 112 ) + 16 * layers ) * layers;
	}

	function versionAt( i ) {

		return i < smallVersions.length ? smallVersions[ i ] : i - 3;
	}

	function stuff( bits, width ) {

		var result = [] ,mask = ( 1 << width ) - 2 ,i = 0 ,j ,word;
		for( ; i < bits.length; i += width ) {
			for( word = j = 0; j < width; j++ ) word = word * 2 + ( 0 === bits[ i + j ] ? 0 : 1 );
			if( !( word & mask ) ) result.push( 1 ), i--; /* both stuffing cases leave the last input bit for the next word */
			else if( ( word & mask ) === mask ) result.push( mask ), i--;
			else result.push( word );
		}
		return result;
	}

	function select( q, bits ) {

		var ver = null == q.ver || '' === q.ver ? 0 : Number( q.ver )
		,typ = q.typ || 'auto' ,ecc = null == q.ecc ? 23 : q.ecc ,inits = q.ini
		,packed = [] ,i ,version ,compact ,layers ,width ,words ,total ,checks;

		if( !isInteger( ver ) || -4 > ver || 32 < ver ) throw new RangeError( 'Unsupported Aztec Code version.' );
		if( 'auto' !== typ && 'compact' !== typ && 'full' !== typ ) throw new RangeError( 'Unsupported Aztec Code type.' );
		if( !isNumber( ecc ) || !( 5 <= ecc && 95 >= ecc ) )
			throw new RangeError( 'Error correction must be from 5% to 95%.' );

		for( i = 0; 36 > i; i++ ) {
			version = versionAt( i );
			compact = 0 > version;
			layers = compact ? -version : version;
			if( ver ? ver !== version : 'compact' === typ && !compact || 'full' === typ && compact ||
				'auto' === typ && !inits && !compact && 4 > layers ) continue;
			if( inits && ( compact ? 1 !== layers : 22 < layers ) ) continue;
			width = wordSize( layers );
			words = packed[ width ] || ( packed[ width ] = stuff( bits, width ) );
			total = capacity( compact, layers ) / width | 0;
			checks = roundUp( total * ecc / 100 ) + 3; /* minimum checkwords per iso/iec 24778, section 11.2 */
			if( ( !compact || 64 >= words.length ) && words.length + checks <= total ) return [ version, words ];
		}
		throw new RangeError( inits && ( -1 > ver || 22 < ver )
			? 'Reader initialization needs Compact 1 or Full 1–22.'
			: 'Message exceeds capacity for this Aztec Code size and error correction.' );
	}

	function checksOf( words, count, width ) {

		var
		 exp = [] ,log = []
		,order = ( 1 << width ) - 1 ,primitive = polynomial[ ( width >> 1 ) - 2 ]
		,generator = [ 1 ] ,result = words.slice()
		,i ,j ,x = 1 ,factor;

		i = count;
		while( i-- ) result[ words.length + i ] = 0;
		for( i = 0; i < order; i++ ) {
			exp[ i ] = x;
			log[ x ] = i;
			if( ( x <<= 1 ) > order ) x ^= primitive;
		}

		for( i = 1; i <= count; i++ ) {
			generator.push( 0 );
			j = i;
			while( j-- )
				if( generator[ j ] ) generator[ j + 1 ] ^= exp[ ( log[ generator[ j ] ] + i ) % order ];
		}

		for( i = 0; i < words.length; i++ ) {
			if( !( factor = result[ i ] ) ) continue;
			factor = log[ factor ];
			j = count + 1;
			while( --j )
				if( generator[ j ] ) result[ i + j ] ^= exp[ ( log[ generator[ j ] ] + factor ) % order ];
		}
		return result.slice( words.length ); /* the remainder gives the reed-solomon checkwords */
	}

	function wordBits( words, width, bits ) {

		for( var i = 0; i < words.length; i++ ) append( bits, words[ i ], width );
		return bits;
	}

	function descriptor( value, compact ) {

		var words = compact ? [ value >> 4, value & 15 ] : [ value >> 12, value >> 8 & 15, value >> 4 & 15, value & 15 ];
		return wordBits( words.concat( checksOf( words, compact ? 5 : 6, 4 ) ), 4, [] );
	}

	function matrixOf( size, compact, base, layers, payload, mode ) {

		var
		 rows = []
		,center = size >> 1 ,half = base >> 1 ,map = []
		,ring = compact ? 5 : 7 ,side = compact ? 7 : 10
		,at = 0 ,i = size ,j ,k ,lo ,hi ,length ,offset ,line ,start ,radius ,parity;

		while( i-- ) {
			rows[ i ] = [];
			j = size;
			while( j-- ) rows[ i ][ j ] = 0;
		}
		if( compact ) {
			i = base;
			while( i-- ) map[ i ] = i;
		} else {
			i = half;
			while( i-- ) {
				line = i + ( i / 15 | 0 ) + 1; /* skip the center line and each reference line after 15 data modules */
				map[ half - 1 - i ] = center - line;
				map[ half + i ] = center + line;
			}
		}

		for( i = 0; i < layers; i++ ) {
			lo = 2 * i;
			hi = base - 1 - lo;
			length = hi - lo - 1;
			j = length;
			while( j-- ) {
				k = 2;
				while( k-- ) {
					offset = at + 2 * j + k;
					rows[ map[ lo + j ] ][ map[ lo + k ] ] = payload[ offset ];
					rows[ map[ hi - k ] ][ map[ lo + j ] ] = payload[ offset + 2 * length ];
					rows[ map[ hi - j ] ][ map[ hi - k ] ] = payload[ offset + 4 * length ];
					rows[ map[ lo + k ] ][ map[ hi - j ] ] = payload[ offset + 6 * length ];
				}
			}
			at += 8 * length;
		}

		i = ( ring + 1 ) >> 1;
		while( i-- ) {
			radius = i << 1;
			j = 2 * radius + 1;
			while( j-- ) {
				offset = center + j - radius;
				rows[ center - radius ][ offset ] = rows[ center + radius ][ offset ] = 1;
				rows[ offset ][ center - radius ] = rows[ offset ][ center + radius ] = 1;
			}
		}
		rows[ center - ring ][ center - ring ] = rows[ center - ring ][ center - ring + 1 ] = 1;
		rows[ center - ring + 1 ][ center - ring ] = rows[ center - ring ][ center + ring ] = 1;
		rows[ center - ring + 1 ][ center + ring ] = rows[ center + ring - 1 ][ center + ring ] = 1;

		start = center - ( compact ? 3 : 5 );
		i = side;
		while( i-- ) {
			offset = start + i + ( !compact && 5 <= i ? 1 : 0 );
			rows[ center - ring ][ offset ] = mode[ i ];
			rows[ offset ][ center + ring ] = mode[ side + i ];
			rows[ center + ring ][ offset ] = mode[ 3 * side - 1 - i ];
			rows[ offset ][ center - ring ] = mode[ 4 * side - 1 - i ];
		}

		if( !compact ) {
			parity = center & 1;
			i = ( center >> 4 ) + 1;
			while( i-- ) {
				line = i << 4;
				j = center + 1 - parity;
				while( j-- ) {
					offset = 2 * j + parity;
					rows[ center - line ][ offset ] = rows[ center + line ][ offset ] = 1;
					rows[ offset ][ center - line ] = rows[ offset ][ center + line ] = 1;
				}
			}
		}
		return rows;
	}

	function rune( q ) {

		if( q.ini || q.gs1 || null != q.sap || null != q.eci || null != q.seg )
			throw new RangeError( 'Aztec Rune takes one number without message controls.' );
		var value = q.msg ,mode ,i;
		if( isString( value ) && /^\d{1,3}$/.test( value ) ) value = Number( value );
		if( !isInteger( value ) || 0 > value || 255 < value )
			throw new RangeError( 'Aztec Rune needs a whole number from 0 to 255.' );
		mode = descriptor( value, true );
		i = mode.length >> 1;
		while( i-- ) mode[ i << 1 ] ^= 1; /* invert alternate mode bits to mark an aztec rune */
		return matrixOf( 11, true, 11, 0, [], mode );
	}

	function encode( q ) {

		if( 'rune' === q.ver ) return rune( q );

		var
		 bits = compactBits( message( q ), structuredPrefix( q ) )
		,selected = select( q, bits ) ,ver = selected[ 0 ] ,words = selected[ 1 ]
		,compact = 0 > ver ,layers = compact ? -ver : ver
		,base = ( compact ? 11 : 14 ) + 4 * layers ,size = sizeOf( base, compact )
		,width = wordSize( layers ) ,total = capacity( compact, layers )
		,checks = ( total / width | 0 ) - words.length
		,modeWidth = compact ? 6 : 11
		,mode = ( layers - 1 ) << modeWidth | words.length - 1
		,payload = [] ,pad = total % width;

		while( pad-- ) payload.push( 0 );
		if( q.ini ) mode |= 1 << ( modeWidth - 1 );
		wordBits( words.concat( checksOf( words, checks, width ) ), width, payload );

		return matrixOf( size, compact, base, layers, payload, descriptor( mode, compact ) );
	}

	function render( M, q ) {

		function contourPath( modules, width, height ) { /* my november's moons and noons */

			var
			 stride = width + 1
			,edges = []
			,emptyRow = []
			,step = [
				   0        /* 0: no edge */
				,  1        /* 1: right */
				,  stride   /* 2: down */
				,  0        /* 3: unused */
				, -1        /* 4: left */
				,  0        /* 5: unused */
				,  0        /* 6: unused */
				,  0        /* 7: unused */
				, -stride   /* 8: up */
			]
			,path = ''
			,y = height
			,x
			,v;

			while( y-- ) { /* collect boundary edges with dark modules on the right */

				var
				 row = modules[ y ]
				,above = modules[ y - 1 ] || emptyRow
				,below = modules[ y + 1 ] || emptyRow
				,rowStart = y * stride;

				x = width;

				while( x-- ) {

					if( !row[ x ] ) continue;

					v = rowStart + x;

					if( !above[ x ] ) edges[ v ] |= 1;
					if( !row[ x + 1 ] ) edges[ v + 1 ] |= 2;
					if( !below[ x ] ) edges[ v + stride + 1 ] |= 4;
					if( !row[ x - 1 ] ) edges[ v + stride ] |= 8;
				}
			}

			var
			 start = edges.length
			,prevX = 0
			,prevY = 0;

			while( start-- ) {
				if( !edges[ start ] ) continue;

				var
				 startX = start % stride
				,startY = ( start / stride ) | 0
				,dx = startX - prevX
				,dy = startY - prevY;

				path += 'm' + dx + ( 0 > dy ? '' : ',' ) + dy;
				prevX = startX;
				prevY = startY;

				var
				 stack = [ start ]
				,route = []
				,previous = start
				,previousStep = 0;

				while( stack.length ) { /* join branches into one closed route */

					var
					 at = stack[ stack.length - 1 ]
					,mask = edges[ at ];

					if( !mask ) {

						var
						 vertex = stack.pop()
						,delta = vertex - previous;

						if( delta !== previousStep )
							route.push( previous );

						previousStep = delta;
						previous = vertex;
						continue;
					}

					var edge = mask & -mask;

					edges[ at ] = mask ^ edge;
					stack.push( at + step[ edge ] );
				}


				var
				 i = route.length
				,turn = start;

				while( --i ) { /* write turns from the reversed route */

					var
					 vertex = route[ i ]
					,offset = vertex - turn;

					path += -stride < offset && offset < stride
						? 'h' + offset
						: 'v' + ( offset / stride );
					turn = vertex;
				}

				path += 'z';
			}

			return path;
		}

		function ishex( c ) {

			return /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test( c );
		}

		function svg( tag, attrs, children ) {

			var el, o, i = 0, len = children ? children.length : 0;

			if( str ) {
				el = '<' + tag;
				for( o in attrs ) el += ' ' + o + '="' + attrs[ o ] + '"';
				return len ? el + '>' + children.join( '' ) + '</' + tag + '>' : el + '/>';
			}

			el = document.createElementNS( ns, tag );
			for( o in attrs ) el.setAttribute( o, attrs[ o ] );
			while( i < len ) el.appendChild( children[ i++ ] );
			return el;
		}

		var
		 size = M.length
		,ns = 'http://www.w3.org/2000/svg' ,str = q.str
		,p = q.pal || [ '#000' ] ,fg = ishex( p[ 0 ] ) ? p[ 0 ] : '#000' ,bg = p[ 1 ]
		,dim = +q.dim || 256 ,pad = +q.pad
		,layers = [] ,path = '' ,side ,mx ,x ,y;

		if( 0 > dim ) dim = -dim;
		if( 0 > pad ) pad = -pad;
		if( !( 0 <= pad ) ) pad = 2;
		side = size + 2 * pad;
		mx = q.mir ? [ -1, 0, 0, 1, size + pad, pad ] : [ 1, 0, 0, 1, pad, pad ];

		if( !q.vrb ) {
			path = contourPath( M, size, size );
		} else {
			y = size;

			while( y-- ) {
				x = size;

				while( x-- ) {
					if( M[ y ][ x ] )
						path += 'M' + x + ',' + y + 'h1v1h-1z';
				}
			}
		}


		if( ishex( bg ) )
		layers.push( svg('path', {

					 'fill'			:  bg
					,'d'			: 'M0,0v' + side + 'h' + side + 'V0Z'
				} ) );

		layers.push( svg('path', {

					 'transform'		: 'matrix(' + mx + ')'
					,'d'			:  path
				} ) );

		return svg('svg', {

					 'viewBox'		: [ 0, 0, side, side ].join(' ')
					,'width'		:  dim
					,'height'		:  dim
					,'fill'			:  fg
					,'shape-rendering'	: 'crispEdges'
					,'xmlns'		:  ns
					,'version'		: '1.1'
				}, layers );

	}

	return render( encode( q ), q );
}

if( 'undefined' !== typeof module && module.exports )
	module.exports = AztecCode;
