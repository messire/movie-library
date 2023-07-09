namespace ML.Core.Models;

/// <summary>
/// Helper class for calculation pretty-size
/// </summary>
public class FileSizeValue
{
    /// <summary>
    /// Index of value in <see cref="ProjectTools.SizeArray"/>
    /// </summary>
    public int Index { get; set; }

    /// <summary>
    /// Pretty file size
    /// </summary>
    public decimal Value { get; set; }

    /// <summary>
    /// Initializes a new instance of the <see cref="FileSizeValue"/> class.
    /// </summary>
    public FileSizeValue(decimal value)
    {
        Index = 0;
        Value = value;
    }
}